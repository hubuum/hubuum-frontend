import {
	expectedTaskIdentity,
	supportsExpectedTask,
} from "@/lib/api/task-guard";
import { EXPECTED_TASK_HEADER } from "@/lib/api/frontend";
import { sessionCredential } from "@/lib/backend-target";
import { NextRequest, NextResponse } from "next/server";

import { buildBackendUrl, getSafeBackendPathForLogs } from "@/lib/api/backend";
import { getProxyRequestBody } from "@/lib/api/proxy-bodies";
import { copySafeIncomingRequestHeaders } from "@/lib/api/proxy-request-headers";
import { artifactRoute } from "@/lib/api/artifact-response";
import { privateProxyResponse } from "@/lib/api/proxy-response";
import { discardAdminProbeResponse, probeAdminAccess } from "@/lib/auth/admin";
import { validateBackendSession } from "@/lib/auth/backend-session-validation";
import { getSessionFromRequest } from "@/lib/auth/session";
import { handleUnauthorizedResponse } from "@/lib/auth/unauthorized-response";
import { rejectCrossOriginBffMutation } from "@/lib/bff-request-origin";
import {
	CORRELATION_ID_HEADER,
	generateCorrelationId,
	normalizeCorrelationId,
} from "@/lib/correlation";
import {
	emitOperationalEvent,
	operationalErrorFields,
	operationalLevelForStatus,
} from "@/lib/operational-events";
import { protectPrivateResponse } from "@/lib/security-policy";

type RouteContext = {
	params: Promise<{
		path: string[];
	}>;
};

type StreamingRequestInit = RequestInit & {
	duplex?: "half";
};

const ALLOWED_METHODS = new Set(["GET", "POST", "PATCH", "PUT", "DELETE"]);

function toUpstreamPath(
	pathParts: string[],
	preserveTrailingSlash: boolean,
): string | null {
	if (!pathParts.length) {
		return null;
	}

	// Next has already decoded each segment. Keep names literal when building a URL.
	const joinedBase = pathParts.map(encodeURIComponent).join("/");
	const joined =
		preserveTrailingSlash && !joinedBase.endsWith("/")
			? `${joinedBase}/`
			: joinedBase;
	if (!joined.startsWith("api/")) {
		return null;
	}

	const path = new URL(`/${joined}`, "http://hubuum.invalid").pathname;
	return path.startsWith("/api/") ? path : null;
}

function headerContentLength(headers: Headers): number | undefined {
	const raw = headers.get("content-length");
	if (!raw || !/^\d+$/.test(raw)) {
		return undefined;
	}
	const parsed = Number.parseInt(raw, 10);
	return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function isAdminOnlyMetaPath(normalizedPath: string): boolean {
	return (
		normalizedPath === "/api/v0/meta" ||
		normalizedPath.startsWith("/api/v0/meta/")
	);
}

function canReuseAdminProbeResponse(
	method: string,
	path: string,
	search: string,
): boolean {
	return method === "GET" && path === "/api/v0/meta/db" && search.length === 0;
}

async function proxyToBackend(request: NextRequest, context: RouteContext) {
	const method = request.method.toUpperCase();
	const correlationId =
		normalizeCorrelationId(request.headers.get(CORRELATION_ID_HEADER)) ??
		generateCorrelationId();
	const sourcePath = getSafeBackendPathForLogs(request.nextUrl.pathname);

	if (!ALLOWED_METHODS.has(method)) {
		emitOperationalEvent("warn", "bff.proxy.rejected", {
			correlation_id: correlationId,
			method,
			reason: "method_not_allowed",
			source_path: sourcePath,
			status: 405,
		});
		return NextResponse.json(
			{ error: "MethodNotAllowed", message: `${method} is not supported.` },
			{
				status: 405,
				headers: {
					[CORRELATION_ID_HEADER]: correlationId,
				},
			},
		);
	}
	const originRejection = rejectCrossOriginBffMutation(request);
	if (originRejection) return originRejection;

	const resolvedParams = await context.params;
	const preserveTrailingSlash =
		request.nextUrl.pathname.length > 1 &&
		request.nextUrl.pathname.endsWith("/");
	const path = toUpstreamPath(resolvedParams.path, preserveTrailingSlash);
	if (!path) {
		emitOperationalEvent("warn", "bff.proxy.rejected", {
			correlation_id: correlationId,
			method,
			reason: "invalid_upstream_path",
			source_path: sourcePath,
			status: 400,
		});
		return NextResponse.json(
			{ error: "BadRequest", message: "Path must begin with api/." },
			{
				status: 400,
				headers: {
					[CORRELATION_ID_HEADER]: correlationId,
				},
			},
		);
	}

	// Approval secrets stay in the dedicated BFF's request memory. Metadata reads
	// remain available for resolving an ambiguous mutation result.
	// Check the same decoded path for all restrictions. Forward the encoded
	// form so resource names retain their literal slashes and percent signs.
	const normalizedPath = decodeURIComponent(path);
	if (
		/^\/api\/v[01]\/auth\/(?:login|refresh|interactions|callbacks)(?:\/|$)/.test(
			normalizedPath,
		) ||
		/^\/api\/v1\/admin\/runtime-settings\/security-candidates(?:\/|$)/.test(
			normalizedPath,
		)
	) {
		const response = NextResponse.json(
			{ message: "Use the frontend sign-in flow." },
			{ status: 403, headers: { [CORRELATION_ID_HEADER]: correlationId } },
		);
		protectPrivateResponse(response.headers);
		return response;
	}

	if (
		method !== "GET" &&
		/^\/api\/v1\/iam\/credential-approvals(?:\/|$)/.test(normalizedPath)
	) {
		const response = NextResponse.json(
			{ message: "Use the credential confirmation flow." },
			{ status: 403, headers: { [CORRELATION_ID_HEADER]: correlationId } },
		);
		protectPrivateResponse(response.headers);
		return response;
	}

	const session = await getSessionFromRequest(request);
	if (!session) {
		emitOperationalEvent("warn", "bff.proxy.unauthenticated", {
			correlation_id: correlationId,
			method,
			source_path: sourcePath,
			status: 401,
		});
		return NextResponse.json(
			{ error: "Unauthorized", message: "Sign in required." },
			{
				status: 401,
				headers: {
					[CORRELATION_ID_HEADER]: correlationId,
				},
			},
		);
	}
	const safePath = getSafeBackendPathForLogs(
		`${path}${request.nextUrl.search}`,
	);
	const startedAt = Date.now();
	const adminCheckUnavailableResponse = () => {
		emitOperationalEvent("error", "bff.proxy.failed", {
			correlation_id: correlationId,
			duration_ms: Date.now() - startedAt,
			method,
			path: safePath,
			reason: "admin_check_unavailable",
			source_path: sourcePath,
			status: 502,
		});
		return NextResponse.json(
			{
				error: "UpstreamUnavailable",
				message: "Failed to verify administrator access.",
			},
			{
				status: 502,
				headers: {
					[CORRELATION_ID_HEADER]: correlationId,
				},
			},
		);
	};
	let reusableAdminResponse: Response | null = null;
	if (isAdminOnlyMetaPath(normalizedPath)) {
		const probe = await probeAdminAccess(
			sessionCredential(session),
			correlationId,
		);
		if (probe.status === "allowed") {
			if (canReuseAdminProbeResponse(method, path, request.nextUrl.search)) {
				reusableAdminResponse = probe.response;
			} else {
				discardAdminProbeResponse(probe.response);
			}
		} else if (probe.status === "forbidden") {
			emitOperationalEvent("warn", "bff.proxy.rejected", {
				correlation_id: correlationId,
				method,
				reason: "admin_required",
				source_path: sourcePath,
				status: 403,
			});
			return NextResponse.json(
				{
					error: "Forbidden",
					message: "Administrator access required.",
				},
				{
					status: 403,
					headers: {
						[CORRELATION_ID_HEADER]: correlationId,
					},
				},
			);
		} else if (probe.status === "unauthorized") {
			const validation = await validateBackendSession({
				correlationId,
				sid: session.sid,
				token: sessionCredential(session),
			});
			if (validation === "expired") {
				emitOperationalEvent("warn", "bff.proxy.unauthenticated", {
					correlation_id: correlationId,
					method,
					reason: "expired_session",
					source_path: sourcePath,
					status: 401,
				});
				const response = NextResponse.json(
					{ error: "Unauthorized", message: "Sign in required." },
					{
						status: 401,
						headers: {
							[CORRELATION_ID_HEADER]: correlationId,
						},
					},
				);
				return handleUnauthorizedResponse(response, request, session);
			}
			if (validation === "valid") {
				emitOperationalEvent("warn", "bff.proxy.rejected", {
					correlation_id: correlationId,
					method,
					reason: "admin_required",
					source_path: sourcePath,
					status: 403,
				});
				return NextResponse.json(
					{
						error: "Forbidden",
						message: "Administrator access required.",
					},
					{
						status: 403,
						headers: {
							[CORRELATION_ID_HEADER]: correlationId,
						},
					},
				);
			}
			return adminCheckUnavailableResponse();
		}

		if (probe.status === "unavailable") {
			return adminCheckUnavailableResponse();
		}
	}

	const artifact = method === "GET" ? artifactRoute(path) : null;
	const attachment =
		artifact !== null && request.nextUrl.searchParams.get("download") === "1";
	const upstreamHeaders = new Headers();
	copySafeIncomingRequestHeaders(request.headers, upstreamHeaders);
	if (artifact) upstreamHeaders.set("accept-encoding", "identity");
	upstreamHeaders.set("authorization", `Bearer ${session.token}`);
	upstreamHeaders.set(CORRELATION_ID_HEADER, correlationId);

	const body = getProxyRequestBody(method, request.body);
	const upstreamRequest: StreamingRequestInit = {
		method,
		headers: upstreamHeaders,
		body,
		cache: "no-store",
		redirect: "error",
		signal: request.signal,
	};
	if (body) {
		upstreamRequest.duplex = "half";
	}

	let upstreamResponse: Response;
	try {
		const credential = sessionCredential(session);
		const targetUrl = new URL(
			await buildBackendUrl(
				path,
				typeof credential === "object" ? credential.target : undefined,
			),
		);
		targetUrl.search = request.nextUrl.search;
		if (attachment) targetUrl.searchParams.delete("download");
		const expected = expectedTaskIdentity(
			targetUrl.searchParams,
			request.headers.get(EXPECTED_TASK_HEADER),
		);
		if (expected !== undefined) {
			const allowed =
				artifact ||
				(method === "GET" &&
					/^\/api\/v1\/(imports\/[1-9]\d*\/results|tasks\/[1-9]\d*\/events)$/.test(
						path,
					)) ||
				(method === "POST" &&
					/^\/api\/v1\/tasks\/[1-9]\d*\/(cancel|acknowledge)$/.test(path));
			const reject = (status: number, message: string) =>
				privateProxyResponse(
					Response.json({ message }, { status }),
					correlationId,
				);
			if (!expected || !allowed)
				return reject(400, "Invalid task UUID precondition.");
			// Older servers silently ignore the header. Check the same backend and
			// credential before sending any guarded body or reading an artifact.
			const capabilities = await fetch(
				new URL("/api/v1/config/lifecycle", targetUrl),
				{
					headers: {
						authorization: `Bearer ${session.token}`,
						[CORRELATION_ID_HEADER]: correlationId,
					},
					cache: "no-store",
					redirect: "error",
					signal: request.signal,
				},
			);
			if (!(await supportsExpectedTask(capabilities))) {
				return reject(
					412,
					"The server cannot verify this task UUID. No operation was attempted.",
				);
			}
			targetUrl.searchParams.delete("expected_task_identity");
			upstreamHeaders.set(EXPECTED_TASK_HEADER, expected);
		}
		upstreamResponse =
			reusableAdminResponse ?? (await fetch(targetUrl, upstreamRequest));
		emitOperationalEvent(
			operationalLevelForStatus(upstreamResponse.status),
			"bff.proxy.completed",
			{
				correlation_id: correlationId,
				duration_ms: Date.now() - startedAt,
				method,
				path: safePath,
				request_bytes: headerContentLength(request.headers),
				response_bytes: headerContentLength(upstreamResponse.headers),
				source_path: sourcePath,
				status: upstreamResponse.status,
			},
		);
	} catch (error) {
		if (reusableAdminResponse) discardAdminProbeResponse(reusableAdminResponse);
		emitOperationalEvent("error", "bff.proxy.failed", {
			correlation_id: correlationId,
			duration_ms: Date.now() - startedAt,
			method,
			path: safePath,
			request_bytes: headerContentLength(request.headers),
			source_path: sourcePath,
			...operationalErrorFields(error),
		});
		return NextResponse.json(
			{
				error: "UpstreamUnavailable",
				message: "Failed to reach backend service.",
			},
			{
				status: 502,
				headers: {
					[CORRELATION_ID_HEADER]: correlationId,
				},
			},
		);
	}

	const response = privateProxyResponse(upstreamResponse, correlationId, {
		artifact,
		attachment,
		// These reports open object links in new tabs; keep the report itself script-disabled and isolated.
		schemaRepairReport:
			/^\/api\/v1\/classes\/[1-9]\d*\/schema\/tasks\/[1-9]\d*\/report\/?$/.test(
				path,
			),
	});

	if (upstreamResponse.status === 401) {
		return handleUnauthorizedResponse(response, request, session);
	}

	return response;
}

export async function GET(request: NextRequest, context: RouteContext) {
	return proxyToBackend(request, context);
}

export async function POST(request: NextRequest, context: RouteContext) {
	return proxyToBackend(request, context);
}

export async function PATCH(request: NextRequest, context: RouteContext) {
	return proxyToBackend(request, context);
}

export async function PUT(request: NextRequest, context: RouteContext) {
	return proxyToBackend(request, context);
}

export async function DELETE(request: NextRequest, context: RouteContext) {
	return proxyToBackend(request, context);
}

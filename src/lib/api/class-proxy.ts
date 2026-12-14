import "server-only";

import { type NextRequest, NextResponse } from "next/server";
import { backendFetchRaw } from "@/lib/api/backend";
import { getProxyRequestBody } from "@/lib/api/proxy-bodies";
import { copySafeIncomingRequestHeaders } from "@/lib/api/proxy-request-headers";
import { privateProxyResponse } from "@/lib/api/proxy-response";
import { getSessionFromRequest } from "@/lib/auth/session";
import { handleUnauthorizedResponse } from "@/lib/auth/unauthorized-response";
import { sessionCredential } from "@/lib/backend-target";
import { rejectCrossOriginBffMutation } from "@/lib/bff-request-origin";
import {
	CORRELATION_ID_HEADER,
	generateCorrelationId,
	normalizeCorrelationId,
} from "@/lib/correlation";
import { parseRouteId } from "@/lib/number-input";
import { PRIVATE_CACHE_CONTROL } from "@/lib/security-policy";

type ClassResource =
	| { kind: "objects" | "relations"; classId: string }
	| { kind: "object-relations"; classId: string; objectId: string };

function classPath(resource: ClassResource, method: string): string | null {
	const classId = parseRouteId(resource.classId);
	if (classId === null) return null;
	const base = `/api/v1/classes/${classId}`;
	switch (resource.kind) {
		case "objects":
			return `${base}/`;
		case "relations":
			return method === "GET"
				? `${base}/related/relations/`
				: `${base}/relations/`;
		case "object-relations": {
			const objectId = parseRouteId(resource.objectId);
			return objectId === null
				? null
				: `${base}/objects/${objectId}/related/relations`;
		}
	}
}

export async function proxyClassRequest(
	request: NextRequest,
	resource: ClassResource,
) {
	const correlationId =
		normalizeCorrelationId(request.headers.get(CORRELATION_ID_HEADER)) ??
		generateCorrelationId();
	const fail = (status: number, error: string, message: string) =>
		NextResponse.json(
			{ error, message },
			{
				status,
				headers: {
					"Cache-Control": PRIVATE_CACHE_CONTROL,
					[CORRELATION_ID_HEADER]: correlationId,
				},
			},
		);
	const { method } = request;
	if (
		method !== "GET" &&
		(method !== "POST" || resource.kind === "object-relations")
	) {
		return fail(405, "MethodNotAllowed", `${method} is not supported.`);
	}
	const rejection = rejectCrossOriginBffMutation(request);
	if (rejection) return rejection;
	const path = classPath(resource, method);
	if (!path) {
		return fail(
			400,
			"BadRequest",
			resource.kind === "object-relations"
				? "classId and objectId must be positive integers."
				: "classId must be a positive integer.",
		);
	}
	const session = await getSessionFromRequest(request);
	if (!session) return fail(401, "Unauthorized", "Sign in required.");

	const headers = new Headers();
	copySafeIncomingRequestHeaders(request.headers, headers);
	const body = getProxyRequestBody(method, request.body);
	const query =
		method === "GET" || resource.kind === "objects"
			? request.nextUrl.search
			: "";
	let upstream: Response;
	try {
		upstream = await backendFetchRaw(path + query, {
			correlationId,
			method,
			token: sessionCredential(session),
			headers,
			body,
			duplex: body ? "half" : undefined,
			signal: request.signal,
		});
	} catch {
		return fail(502, "UpstreamUnavailable", "Failed to reach backend service.");
	}
	const response = privateProxyResponse(upstream, correlationId);
	return upstream.status === 401
		? handleUnauthorizedResponse(response, request, session)
		: response;
}

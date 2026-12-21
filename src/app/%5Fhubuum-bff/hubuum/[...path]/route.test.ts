import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	clearSessionCookie: vi.fn(),
	discardAdminProbeResponse: vi.fn((response: Response) => {
		void response.body?.cancel();
	}),
	invalidateRejectedSession: vi.fn().mockResolvedValue(true),
	emitOperationalEvent: vi.fn(),
	fetch: vi.fn(),
	getSessionFromRequest: vi.fn(),
	probeAdminAccess: vi.fn(),
	validateBackendSession: vi.fn(),
}));

vi.mock("@/lib/api/backend", () => ({
	buildBackendUrl: (path: string) => `https://backend.example${path}`,
	getSafeBackendPathForLogs: (path: string) => path,
}));

vi.mock("@/lib/auth/admin", () => ({
	discardAdminProbeResponse: mocks.discardAdminProbeResponse,
	probeAdminAccess: mocks.probeAdminAccess,
}));

vi.mock("@/lib/auth/backend-session-validation", () => ({
	validateBackendSession: mocks.validateBackendSession,
}));

vi.mock("@/lib/auth/session", () => ({
	clearSessionCookie: mocks.clearSessionCookie,
	invalidateRejectedSession: mocks.invalidateRejectedSession,
	getSessionFromRequest: mocks.getSessionFromRequest,
}));

vi.mock("@/lib/operational-events", () => ({
	emitOperationalEvent: mocks.emitOperationalEvent,
	operationalErrorFields: () => ({}),
	operationalLevelForStatus: () => "info",
}));

import { GET, PATCH, POST } from "@/app/%5Fhubuum-bff/hubuum/[...path]/route";

const session = {
	generation: "old-generation",
	createdAt: Date.now(),
	lastSeen: Date.now(),
	sid: "session-id",
	token: "backend-token",
	username: "admin",
};

function routeContext(path: string[]) {
	return { params: Promise.resolve({ path }) };
}

function request(path: string): NextRequest {
	return new NextRequest(`https://console.example/_hubuum-bff/hubuum/${path}`, {
		headers: {
			"X-Correlation-Id": "78a802c3-5427-4a0e-a64a-90189f393393",
		},
	});
}

describe("generic BFF proxy admin gate", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.stubGlobal("fetch", mocks.fetch);
		mocks.getSessionFromRequest.mockResolvedValue(session);
		mocks.probeAdminAccess.mockResolvedValue({ status: "forbidden" });
		mocks.validateBackendSession.mockResolvedValue("valid");
	});

	const identity = "00000000-0000-4000-8000-000000000123";
	const header = "X-Hubuum-Expected-Task-Identity";

	it.each(["exports", "backups"])(
		"guards a native %s download only after affirmative discovery",
		async (kind) => {
			const path = `api/v1/${kind}/42/output`;
			mocks.fetch
				.mockResolvedValueOnce(
					Response.json({ task_identity_precondition: "available" }),
				)
				.mockResolvedValueOnce(
					Response.json({ message: "unavailable" }, { status: 404 }),
				);
			const response = await GET(
				request(`${path}?download=1&expected_task_identity=${identity}`),
				routeContext(path.split("/")),
			);
			expect(response.status).toBe(404);
			expect(mocks.fetch).toHaveBeenCalledTimes(2);
			const [capabilities, operation] = mocks.fetch.mock.calls;
			expect(capabilities[0].pathname).toBe("/api/v1/config/lifecycle");
			expect(capabilities[1].headers.authorization).toBe(
				"Bearer backend-token",
			);
			expect(operation[0].href).toBe(`https://backend.example/${path}`);
			expect(operation[1].headers.get(header)).toBe(identity);
			expect(operation[1].headers.get("accept-encoding")).toBe("identity");
		},
	);

	it.each([
		{},
		{ task_identity_precondition: "disabled" },
		{ task_identity_precondition: true },
	])(
		"never sends a guarded cancellation when support is ambiguous (%j)",
		async (data) => {
			const path = "api/v1/tasks/42/cancel";
			mocks.fetch.mockResolvedValueOnce(Response.json(data));
			const incoming = new NextRequest(
				`https://console.example/_hubuum-bff/hubuum/${path}`,
				{
					method: "POST",
					headers: { Origin: "https://console.example", [header]: identity },
					body: '{"reason":"private reason"}',
				},
			);
			const response = await POST(incoming, routeContext(path.split("/")));
			expect(response.status).toBe(412);
			expect(response.headers.get("cache-control")).toContain("no-store");
			expect(mocks.fetch).toHaveBeenCalledOnce();
			const [url, init] = mocks.fetch.mock.calls[0];
			expect(url.pathname).toBe("/api/v1/config/lifecycle");
			expect(init.body).toBeUndefined();
		},
	);

	it.each(["tasks/42/events", "imports/42/results"])(
		"binds %s to the UUID and keeps page parameters",
		async (suffix) => {
			const path = `api/v1/${suffix}`;
			mocks.fetch
				.mockResolvedValueOnce(
					Response.json({ task_identity_precondition: "available" }),
				)
				.mockResolvedValueOnce(Response.json([]));
			const incoming = request(`${path}?limit=5&sort=id.desc`);
			incoming.headers.set(header, identity);
			const response = await GET(incoming, routeContext(path.split("/")));
			expect(response.status).toBe(200);
			const [url, init] = mocks.fetch.mock.calls[1];
			expect(url.search).toBe("?limit=5&sort=id.desc");
			expect(init.headers.get(header)).toBe(identity);
		},
	);

	it.each(["", "bad", `${identity}&expected_task_identity=${identity}`])(
		"rejects malformed or duplicate UUIDs (%s)",
		async (provided) => {
			const path = "api/v1/exports/42/output";
			const response = await GET(
				request(`${path}?expected_task_identity=${provided}`),
				routeContext(path.split("/")),
			);
			expect(response.status).toBe(400);
			expect(mocks.fetch).not.toHaveBeenCalled();
		},
	);

	it.each([
		"api/v1/auth/login",
		"api/v1/auth/refresh",
		"api/v0/auth/login",
		"api/v1/auth/%72efresh",
		"api/v1/auth/refresh/",
		"api/v1/auth/interactions",
		"api/v1/%61uth/interactions",
		"api/v1/auth%2Finteractions",
		"api/v1/auth/%69nteractions",
		"api/v1/auth/interactions/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa/complete",
		"api/v1/auth/callbacks/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa",
		"api/v1/admin/runtime-settings/security-candidates",
		"api/v1/admin/runtime-settings/%73ecurity-candidates",
	])("blocks raw session issuance via %s", async (path) => {
		const response = await POST(
			new NextRequest(`https://console.example/_hubuum-bff/hubuum/${path}`, {
				method: "POST",
				headers: { Origin: "https://console.example" },
				body: "{}",
			}),
			routeContext(path.split("/").map(decodeURIComponent)),
		);
		expect(response.status).toBe(403);
		expect(response.headers.get("cache-control")).toBe("private, no-store");
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it.each(["rack#1", "rack?1", "rack/1", "rack%2F1", "rack\\1", "føø & bar"])(
		"preserves literal resource name %s for reads and writes",
		async (name) => {
			for (const method of ["GET", "PATCH"] as const) {
				mocks.fetch.mockResolvedValue(Response.json({ name }));
				const path = `api/v1/classes/by-name/${encodeURIComponent(name)}`;
				const incoming = new NextRequest(
					`https://console.example/_hubuum-bff/hubuum/${path}?limit=25`,
					{
						method,
						headers: { Origin: "https://console.example" },
						...(method === "PATCH"
							? { body: '{"description":"changed"}' }
							: {}),
					},
				);
				const response = await (method === "GET" ? GET : PATCH)(
					incoming,
					routeContext(["api", "v1", "classes", "by-name", name]),
				);
				expect(response.status).toBe(200);
				const target = mocks.fetch.mock.lastCall?.[0] as URL;
				expect(target.pathname).toBe(
					`/api/v1/classes/by-name/${encodeURIComponent(name)}`,
				);
				expect(target.search).toBe("?limit=25");
				expect(target.hash).toBe("");
			}
		},
	);

	it.each(["GET", "PATCH"] as const)(
		"preserves a rotated session after a late %s rejection without replaying it",
		async (method) => {
			mocks.invalidateRejectedSession.mockResolvedValueOnce(false);
			mocks.fetch.mockResolvedValue(
				Response.json({ message: "Old credential expired" }, { status: 401 }),
			);
			const incoming = new NextRequest(
				"https://console.example/_hubuum-bff/hubuum/api/v1/classes/1",
				{
					method,
					headers: {
						Origin: "https://console.example",
						"X-Correlation-Id": "late-request",
					},
					...(method === "PATCH" ? { body: "{}" } : {}),
				},
			);
			const response = await (method === "GET" ? GET : PATCH)(
				incoming,
				routeContext(["api", "v1", "classes", "1"]),
			);
			expect(response.status).toBe(409);
			expect(await response.json()).toMatchObject({ error: "session_rotated" });
			expect(response.headers.get("X-Correlation-Id")).toBe("late-request");
			expect(response.headers.get("Cache-Control")).toBe("private, no-store");
			expect(mocks.invalidateRejectedSession).toHaveBeenCalledWith(session);
			expect(mocks.clearSessionCookie).not.toHaveBeenCalled();
			expect(mocks.fetch).toHaveBeenCalledOnce();
		},
	);

	it("preserves a rotated session even if the rejected upstream body fails to cancel", async () => {
		mocks.invalidateRejectedSession.mockResolvedValueOnce(false);
		const cancel = vi.fn(() =>
			Promise.reject(new Error("Upstream disconnected")),
		);
		mocks.fetch.mockResolvedValue(
			new Response(new ReadableStream({ cancel }), { status: 401 }),
		);
		const response = await GET(
			request("api/v1/classes/1"),
			routeContext(["api", "v1", "classes", "1"]),
		);
		expect(response.status).toBe(409);
		expect(await response.json()).toMatchObject({ error: "session_rotated" });
		expect(cancel).toHaveBeenCalledOnce();
		expect(mocks.clearSessionCookie).not.toHaveBeenCalled();
	});

	it("preserves resource names containing an already decoded percent sign", async () => {
		mocks.fetch.mockResolvedValue(Response.json({ name: "100%" }));
		const response = await GET(
			request("api/v1/classes/by-name/100%25"),
			routeContext(["api", "v1", "classes", "by-name", "100%"]),
		);
		expect(response.status).toBe(200);
		expect(mocks.fetch).toHaveBeenCalledOnce();
	});

	it.each([
		"credential-approvals",
		"%63redential-approvals",
		"credential-approvals/",
	])("blocks browser approval issuance via %s", async (segment) => {
		const path = `api/v1/iam/${segment}`;
		const response = await POST(
			new NextRequest(`https://console.example/_hubuum-bff/hubuum/${path}`, {
				method: "POST",
				headers: { Origin: "https://console.example" },
				body: "{}",
			}),
			routeContext(path.split("/").map(decodeURIComponent)),
		);
		expect(response.status).toBe(403);
		expect(response.headers.get("cache-control")).toBe("private, no-store");
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it.each([
		"api/v1/classes/10/schema/tasks/20/report",
		"api/v1/classes/10/schema/tasks/20/report?download=true",
	])(
		"preserves schema report bytes and working object links for %s",
		async (path) => {
			const html =
				'<a href="https://console.example/objects/10/100" target="_blank" rel="noopener noreferrer">Object #100</a>';
			mocks.fetch.mockResolvedValue(
				new Response(html, {
					headers: {
						"Content-Type": "text/html",
						"Content-Disposition": 'attachment; filename="repair.html"',
					},
				}),
			);
			const response = await GET(
				request(path),
				routeContext(path.split("?")[0].split("/")),
			);
			expect(await response.text()).toBe(html);
			expect(response.headers.get("content-security-policy")).toContain(
				"sandbox allow-popups allow-popups-to-escape-sandbox;",
			);
			expect(response.headers.get("content-security-policy")).not.toMatch(
				/allow-scripts|allow-same-origin/,
			);
			expect(response.headers.get("content-disposition")).toContain(
				"repair.html",
			);
			expect(response.headers.get("cache-control")).toBe("private, no-store");
		},
	);

	it.each([
		"text/html; charset=utf-8",
		"application/xhtml+xml",
		"image/svg+xml",
	])(
		"isolates active report output served as %s and preserves export diagnostics",
		async (contentType) => {
			mocks.fetch.mockResolvedValue(
				new Response("<script>fetch('/_hubuum-bff/auth/session')</script>", {
					headers: {
						"Content-Type": contentType,
						"Cache-Control": "public, max-age=3600",
						"X-Hubuum-Export-Warnings": "3",
						"X-Hubuum-Export-Truncated": "true",
					},
				}),
			);
			const response = await GET(
				request("api/v1/exports/42/output"),
				routeContext(["api", "v1", "exports", "42", "output"]),
			);
			expect(response.status).toBe(200);
			expect(response.headers.get("Content-Security-Policy")).toContain(
				"sandbox;",
			);
			expect(response.headers.get("Content-Security-Policy")).not.toContain(
				"allow-same-origin",
			);
			expect(response.headers.get("Cache-Control")).toBe("private, no-store");
			expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
			expect(response.headers.get("X-Hubuum-Export-Warnings")).toBe("3");
			expect(response.headers.get("X-Hubuum-Export-Truncated")).toBe("true");
		},
	);

	it("rejects meta requests from an ordinary authenticated session", async () => {
		const response = await GET(
			request("api/v0/meta/counts"),
			routeContext(["api", "v0", "meta", "counts"]),
		);

		expect(response.status).toBe(403);
		await expect(response.json()).resolves.toEqual({
			error: "Forbidden",
			message: "Administrator access required.",
		});
		expect(mocks.probeAdminAccess).toHaveBeenCalledWith(
			"backend-token",
			"78a802c3-5427-4a0e-a64a-90189f393393",
		);
		expect(mocks.validateBackendSession).not.toHaveBeenCalled();
		expect(mocks.fetch).not.toHaveBeenCalled();
		expect(mocks.emitOperationalEvent).toHaveBeenCalledWith(
			"warn",
			"bff.proxy.rejected",
			expect.objectContaining({ reason: "admin_required", status: 403 }),
		);
	});

	it("recognizes meta targets after canonical path normalization", async () => {
		const response = await GET(
			request("api/v0/other/../meta/db"),
			routeContext(["api", "v0", "other", "..", "meta", "db"]),
		);

		expect(response.status).toBe(403);
		expect(mocks.probeAdminAccess).toHaveBeenCalledOnce();
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it("applies the same admin check to decoded meta segments", async () => {
		const response = await GET(
			request("api/v0/meta%2Fcounts"),
			routeContext(["api", "v0", "meta/counts"]),
		);
		expect(response.status).toBe(403);
		expect(mocks.probeAdminAccess).toHaveBeenCalledOnce();
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it("confirms that a 401 probe belongs to a valid non-admin session", async () => {
		mocks.probeAdminAccess.mockResolvedValue({ status: "unauthorized" });

		const response = await GET(
			request("api/v0/meta/counts"),
			routeContext(["api", "v0", "meta", "counts"]),
		);

		expect(response.status).toBe(403);
		expect(mocks.validateBackendSession).toHaveBeenCalledOnce();
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it("clears an expired session instead of reporting an admin denial", async () => {
		mocks.probeAdminAccess.mockResolvedValue({ status: "unauthorized" });
		mocks.validateBackendSession.mockResolvedValue("expired");
		const incomingRequest = request("api/v0/meta/counts");

		const response = await GET(
			incomingRequest,
			routeContext(["api", "v0", "meta", "counts"]),
		);

		expect(response.status).toBe(401);
		expect(mocks.invalidateRejectedSession).toHaveBeenCalledWith(session);
		expect(mocks.clearSessionCookie).toHaveBeenCalledWith(
			response,
			incomingRequest,
		);
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it.each([
		["failed admin probe", { status: "unavailable" }, "valid"],
		[
			"unavailable session validation",
			{ status: "unauthorized" },
			"unavailable",
		],
	] as const)("returns 502 for %s", async (_label, probe, validation) => {
		mocks.probeAdminAccess.mockResolvedValue(probe);
		mocks.validateBackendSession.mockResolvedValue(validation);

		const response = await GET(
			request("api/v0/meta/counts"),
			routeContext(["api", "v0", "meta", "counts"]),
		);

		expect(response.status).toBe(502);
		await expect(response.json()).resolves.toEqual({
			error: "UpstreamUnavailable",
			message: "Failed to verify administrator access.",
		});
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it("proxies meta requests for an administrator", async () => {
		const probeResponse = Response.json({ database: "ready" });
		mocks.probeAdminAccess.mockResolvedValue({
			response: probeResponse,
			status: "allowed",
		});
		mocks.fetch.mockResolvedValue(
			Response.json({ counts: { users: 4 } }, { status: 200 }),
		);

		const response = await GET(
			request("api/v0/meta/counts"),
			routeContext(["api", "v0", "meta", "counts"]),
		);

		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toEqual({ counts: { users: 4 } });
		expect(mocks.probeAdminAccess).toHaveBeenCalledOnce();
		expect(mocks.validateBackendSession).not.toHaveBeenCalled();
		expect(mocks.discardAdminProbeResponse).toHaveBeenCalledWith(probeResponse);
		expect(mocks.fetch).toHaveBeenCalledOnce();
	});

	it("reuses the successful admin probe for an exact meta/db GET", async () => {
		mocks.probeAdminAccess.mockResolvedValue({
			response: Response.json({ database: "ready" }),
			status: "allowed",
		});

		const response = await GET(
			request("api/v0/meta/db"),
			routeContext(["api", "v0", "meta", "db"]),
		);

		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toEqual({ database: "ready" });
		expect(mocks.probeAdminAccess).toHaveBeenCalledOnce();
		expect(mocks.fetch).not.toHaveBeenCalled();
	});

	it("does not run the admin check for non-meta API requests", async () => {
		mocks.fetch.mockResolvedValue(Response.json([{ id: 1 }], { status: 200 }));

		const response = await GET(
			request("api/v1/classes"),
			routeContext(["api", "v1", "classes"]),
		);

		expect(response.status).toBe(200);
		expect(mocks.probeAdminAccess).not.toHaveBeenCalled();
		expect(mocks.validateBackendSession).not.toHaveBeenCalled();
		expect(mocks.fetch).toHaveBeenCalledOnce();
	});
});

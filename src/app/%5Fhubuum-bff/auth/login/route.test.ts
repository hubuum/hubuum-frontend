import { sessionCredentials } from "@/test/session-fixtures";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	backendFetchRaw: vi.fn(),
	createSession: vi.fn(async () => "session-id"),
	setSessionCookie: vi.fn(),
}));

vi.mock("@/lib/api/backend", () => ({
	backendFetchRaw: mocks.backendFetchRaw,
}));

vi.mock("@/lib/auth/session", () => ({
	createSession: mocks.createSession,
	setSessionCookie: mocks.setSessionCookie,
}));

vi.mock("@/lib/backend-target", () => ({
	getBackendTarget: async () => ({
		origin: "https://backend.test",
		revision: "connection-1",
	}),
}));

import { POST } from "@/app/%5Fhubuum-bff/auth/login/route";

const pair = sessionCredentials({ access_token: "issued-token" });
const loginUrl = "https://console.example/_hubuum-bff/auth/login";

function jsonLoginRequest(headers: HeadersInit = {}): NextRequest {
	return new NextRequest(loginUrl, {
		body: JSON.stringify({ name: "admin", password: "secret" }),
		headers: {
			"Content-Type": "application/json",
			...headers,
		},
		method: "POST",
	});
}

function formLoginRequest(headers: HeadersInit = {}): NextRequest {
	return new NextRequest(loginUrl, {
		body: new URLSearchParams({ username: "admin", password: "secret" }),
		headers,
		method: "POST",
	});
}

describe("login route request origin", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		mocks.createSession.mockResolvedValue("session-id");
		mocks.backendFetchRaw
			.mockResolvedValueOnce(Response.json(pair))
			.mockResolvedValueOnce(
				Response.json({
					principal: { identity_scope: "local", name: "admin" },
				}),
			);
	});

	it("rejects a cross-origin JSON login before contacting Hubuum", async () => {
		const response = await POST(
			jsonLoginRequest({ Origin: "https://attacker.example" }),
		);

		expect(response.status).toBe(403);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(mocks.backendFetchRaw).not.toHaveBeenCalled();
		expect(mocks.createSession).not.toHaveBeenCalled();
	});

	it("rejects a same-site sibling form login", async () => {
		const response = await POST(
			formLoginRequest({
				Origin: "https://sibling.example",
				"Sec-Fetch-Site": "same-site",
			}),
		);

		expect(response.status).toBe(403);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(mocks.backendFetchRaw).not.toHaveBeenCalled();
		expect(mocks.createSession).not.toHaveBeenCalled();
	});

	it("rejects contradictory cross-site Fetch Metadata", async () => {
		const response = await POST(
			jsonLoginRequest({
				Origin: "https://console.example",
				"Sec-Fetch-Site": "cross-site",
			}),
		);

		expect(response.status).toBe(403);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(mocks.backendFetchRaw).not.toHaveBeenCalled();
	});

	it("rejects login when both Origin and Fetch Metadata are missing", async () => {
		const response = await POST(jsonLoginRequest());

		expect(response.status).toBe(403);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(mocks.backendFetchRaw).not.toHaveBeenCalled();
	});

	it("accepts a same-origin JSON login", async () => {
		const request = jsonLoginRequest({ Origin: "https://console.example" });
		const response = await POST(request);

		expect(response.status).toBe(200);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(await response.json()).toEqual({ authenticated: true });
		expect(mocks.backendFetchRaw.mock.calls[0][1].body).toContain(
			"hubuum-frontend",
		);
		expect(mocks.backendFetchRaw).toHaveBeenCalledTimes(2);
		expect(mocks.createSession).toHaveBeenCalledWith(pair, "admin", {
			origin: "https://backend.test",
			revision: "connection-1",
		});
		for (const [, options] of mocks.backendFetchRaw.mock.calls) {
			expect(options.target).toEqual({
				origin: "https://backend.test",
				revision: "connection-1",
			});
		}
		expect(mocks.setSessionCookie).toHaveBeenCalledWith(
			response,
			"session-id",
			Date.parse(pair.refresh_expires_at),
			request,
		);
	});

	it("rejects sign-in from a stale login page before sending credentials", async () => {
		const response = await POST(
			jsonLoginRequest({
				Origin: "https://console.example",
				"X-Hubuum-Backend-Revision": "previous",
			}),
		);
		expect(response.status).toBe(409);
		expect(mocks.backendFetchRaw).not.toHaveBeenCalled();
		expect(mocks.createSession).not.toHaveBeenCalled();
	});

	it("reports an outage without exposing the backend error", async () => {
		mocks.backendFetchRaw
			.mockReset()
			.mockRejectedValue(new Error("private details"));
		const response = await POST(
			jsonLoginRequest({ Origin: "https://console.example" }),
		);
		expect(response.status).toBe(503);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(await response.text()).not.toContain("private details");
		expect(mocks.createSession).not.toHaveBeenCalled();
	});

	it("revokes a session when an explicit local login returns another scope", async () => {
		mocks.backendFetchRaw
			.mockReset()
			.mockResolvedValueOnce(Response.json(pair))
			.mockResolvedValueOnce(
				Response.json({
					principal: { identity_scope: "directory", name: "admin" },
				}),
			)
			.mockResolvedValueOnce(new Response(null, { status: 204 }));
		const response = await POST(
			new NextRequest(loginUrl, {
				method: "POST",
				headers: {
					Origin: "https://console.example",
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					name: "admin",
					identity_scope: "local",
					password: "fixture",
				}),
			}),
		);
		expect(response.status).toBe(400);
		expect(mocks.createSession).not.toHaveBeenCalled();
		expect(mocks.backendFetchRaw).toHaveBeenLastCalledWith(
			"/api/v1/auth/logout",
			expect.objectContaining({ token: pair.access_token }),
		);
	});

	it.each([401, 403])(
		"does not create a local session after an explicit identity rejection (%s)",
		async (status) => {
			const rejected = Response.json({}, { status });
			mocks.backendFetchRaw
				.mockReset()
				.mockResolvedValueOnce(Response.json(pair))
				.mockResolvedValueOnce(rejected)
				.mockResolvedValueOnce(new Response(null, { status: 204 }));
			const response = await POST(
				jsonLoginRequest({ Origin: "https://console.example" }),
			);
			expect(response.status).toBe(status);
			expect(rejected.bodyUsed).toBe(true);
			expect(mocks.createSession).not.toHaveBeenCalled();
			expect(mocks.backendFetchRaw).toHaveBeenLastCalledWith(
				"/api/v1/auth/logout",
				expect.objectContaining({ token: pair.access_token }),
			);
		},
	);

	it("retains local sign-in when the older identity endpoint is missing", async () => {
		mocks.backendFetchRaw
			.mockReset()
			.mockResolvedValueOnce(Response.json(pair))
			.mockResolvedValueOnce(new Response(null, { status: 404 }));
		const response = await POST(
			jsonLoginRequest({ Origin: "https://console.example" }),
		);
		expect(response.status).toBe(200);
		expect(mocks.createSession).toHaveBeenCalledOnce();
	});

	it("accepts a same-origin form login", async () => {
		const response = await POST(
			formLoginRequest({ Origin: "https://console.example" }),
		);

		expect(response.status).toBe(303);
		expect(response.headers.get("cache-control")).toContain("no-store");
		expect(response.headers.get("location")).toBe("/app");
		expect(mocks.backendFetchRaw).toHaveBeenCalledTimes(2);
		expect(mocks.createSession).toHaveBeenCalledOnce();
	});

	it.each([
		["invalid input", 400],
		["rejected credentials", 401],
		["invalid upstream response", 502],
		["unavailable store", 503],
	] as const)("does not cache %s", async (scenario, status) => {
		let request = jsonLoginRequest({ Origin: "https://console.example" });
		if (scenario === "invalid input") {
			request = new NextRequest(loginUrl, {
				method: "POST",
				headers: {
					Origin: "https://console.example",
					"Content-Type": "application/json",
				},
				body: "{}",
			});
		} else if (scenario === "rejected credentials") {
			mocks.backendFetchRaw
				.mockReset()
				.mockResolvedValue(Response.json({}, { status: 401 }));
		} else if (scenario === "invalid upstream response") {
			mocks.backendFetchRaw.mockReset().mockResolvedValue(Response.json({}));
		} else {
			mocks.backendFetchRaw.mockResolvedValue(
				new Response(null, { status: 204 }),
			);
			mocks.createSession.mockRejectedValue(new Error("Store unavailable"));
		}
		const response = await POST(request);
		expect(response.status).toBe(status);
		expect(response.headers.get("cache-control")).toContain("no-store");
	});
});

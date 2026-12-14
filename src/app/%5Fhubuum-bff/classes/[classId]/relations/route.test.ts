import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	backendFetchRaw: vi.fn(),
	clearSessionCookie: vi.fn(),
	invalidateRejectedSession: vi.fn().mockResolvedValue(true),
	getSessionFromRequest: vi.fn(),
}));

vi.mock("@/lib/api/backend", () => ({
	backendFetchRaw: mocks.backendFetchRaw,
}));

vi.mock("@/lib/auth/session", () => ({
	clearSessionCookie: mocks.clearSessionCookie,
	invalidateRejectedSession: mocks.invalidateRejectedSession,
	getSessionFromRequest: mocks.getSessionFromRequest,
}));

import { GET as objectRelations } from "@/app/%5Fhubuum-bff/classes/[classId]/[objectId]/relations/route";
import {
	GET as objects,
	POST as createObject,
} from "@/app/%5Fhubuum-bff/classes/[classId]/objects/route";
import {
	GET,
	POST,
} from "@/app/%5Fhubuum-bff/classes/[classId]/relations/route";

const session = {
	createdAt: Date.now(),
	lastSeen: Date.now(),
	sid: "session-id",
	token: "backend-token",
	username: "admin",
};

function routeContext(classId: string) {
	return { params: Promise.resolve({ classId }) };
}

describe("class relations helper route", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.getSessionFromRequest.mockResolvedValue(session);
	});

	it.each(["7oops", "7.5", "9007199254740993"])(
		"rejects malformed IDs (%s) before reading a session or submitting a write",
		async (id) => {
			const request = new NextRequest("https://console.example/", {
				method: "POST",
				headers: { Origin: "https://console.example" },
			});
			for (const submit of [POST, createObject]) {
				expect((await submit(request, routeContext(id))).status).toBe(400);
			}
			const response = await objectRelations(
				new NextRequest("https://console.example/"),
				{
					params: Promise.resolve({ classId: "7", objectId: id }),
				},
			);
			expect(response.status).toBe(400);
			expect(mocks.getSessionFromRequest).not.toHaveBeenCalled();
			expect(mocks.backendFetchRaw).not.toHaveBeenCalled();
		},
	);

	it("rejects cross-origin writes before touching the session", async () => {
		const request = new NextRequest("https://console.example/", {
			method: "POST",
			headers: { Origin: "https://other.example" },
		});
		expect((await POST(request, routeContext("7"))).status).toBe(403);
		expect(mocks.getSessionFromRequest).not.toHaveBeenCalled();
		expect(mocks.backendFetchRaw).not.toHaveBeenCalled();
	});

	it("streams the original write with its idempotency key and server-side credential", async () => {
		const request = new NextRequest("https://console.example/", {
			method: "POST",
			headers: {
				Origin: "https://console.example",
				"Idempotency-Key": "request-key",
				"Content-Type": "application/json",
				Authorization: "Bearer ignored",
			},
			body: "{}",
		});
		mocks.backendFetchRaw.mockResolvedValue(Response.json({}, { status: 201 }));
		const response = await createObject(request, routeContext("7"));
		expect(response.status).toBe(201);
		const [path, init] = mocks.backendFetchRaw.mock.calls[0];
		expect(path).toBe("/api/v1/classes/7/");
		expect(init.token).toBe(session.token);
		expect(init.headers.has("authorization")).toBe(false);
		expect(init.headers.get("idempotency-key")).toBe("request-key");
		expect(init.body).toBe(request.body);
		expect(init.duplex).toBe("half");
	});

	it("invalidates only the rejected session on unauthorized writes", async () => {
		mocks.backendFetchRaw.mockResolvedValue(
			new Response(null, { status: 401 }),
		);
		const request = new NextRequest("https://console.example/", {
			method: "POST",
			headers: { Origin: "https://console.example" },
		});
		const response = await POST(request, routeContext("7"));
		expect(response.status).toBe(401);
		expect(mocks.invalidateRejectedSession).toHaveBeenCalledWith(session);
		expect(mocks.clearSessionCookie).toHaveBeenCalledWith(response, request);
	});

	it("keeps upstream output private and isolates unexpected HTML", async () => {
		const request = new NextRequest("https://console.example/");
		mocks.backendFetchRaw.mockResolvedValue(
			new Response("unavailable", {
				status: 502,
				headers: { "Content-Type": "text/html", "Cache-Control": "public" },
			}),
		);
		const response = await objects(request, routeContext("7"));
		expect(response.status).toBe(502);
		expect(response.headers.get("cache-control")).toBe("private, no-store");
		expect(response.headers.get("content-security-policy")).toContain(
			"sandbox;",
		);
		expect(response.headers.get("x-content-type-options")).toBe("nosniff");
	});

	it("preserves empty responses and request cancellation", async () => {
		const request = new NextRequest("https://console.example/");
		mocks.backendFetchRaw.mockResolvedValue(
			new Response(null, { status: 204 }),
		);
		const response = await GET(request, routeContext("7"));
		expect(response.status).toBe(204);
		expect(response.body).toBeNull();
		expect(mocks.backendFetchRaw.mock.calls[0][1].signal).toBe(request.signal);
	});

	it("uses the object relations endpoint with cursor pagination", async () => {
		mocks.backendFetchRaw.mockResolvedValue(
			Response.json([], {
				headers: { "X-Next-Cursor": "next" },
			}),
		);
		const request = new NextRequest(
			"https://console.example/?cursor=a%2Fb&include_total=false",
		);
		const response = await objectRelations(request, {
			params: Promise.resolve({ classId: "7", objectId: "12" }),
		});
		expect(mocks.backendFetchRaw).toHaveBeenCalledWith(
			"/api/v1/classes/7/objects/12/related/relations?cursor=a%2Fb&include_total=false",
			expect.objectContaining({ method: "GET" }),
		);
		expect(response.headers.get("x-next-cursor")).toBe("next");
	});

	it("forwards GET pagination parameters and response headers", async () => {
		mocks.backendFetchRaw.mockResolvedValue(
			Response.json([{ id: 301 }], {
				headers: {
					ETag: '"relations-page"',
					"X-Next-Cursor": "next-page",
					"X-Page-Limit": "250",
					"X-Prev-Cursor": "previous-page",
					"X-Total-Count": "301",
				},
			}),
		);
		const request = new NextRequest(
			"https://console.example/_hubuum-bff/classes/7/relations?limit=250&sort=id.asc&cursor=opaque%2Fcursor%3Fx%3D1&include_total=false",
			{
				headers: {
					"X-Correlation-Id": "78a802c3-5427-4a0e-a64a-90189f393393",
				},
			},
		);

		const response = await GET(request, routeContext("7"));

		expect(mocks.backendFetchRaw).toHaveBeenCalledWith(
			"/api/v1/classes/7/related/relations/?limit=250&sort=id.asc&cursor=opaque%2Fcursor%3Fx%3D1&include_total=false",
			expect.objectContaining({
				correlationId: "78a802c3-5427-4a0e-a64a-90189f393393",
				method: "GET",
				token: "backend-token",
			}),
		);
		expect(response.status).toBe(200);
		await expect(response.json()).resolves.toEqual([{ id: 301 }]);
		expect(response.headers.get("etag")).toBe('"relations-page"');
		expect(response.headers.get("X-Next-Cursor")).toBe("next-page");
		expect(response.headers.get("X-Prev-Cursor")).toBe("previous-page");
		expect(response.headers.get("X-Total-Count")).toBe("301");
		expect(response.headers.get("X-Page-Limit")).toBe("250");
	});
});

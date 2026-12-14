import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	clearSessionCookie: vi.fn(),
	invalidateRejectedSession: vi.fn().mockResolvedValue(true),
	getCurrentPrincipalId: vi.fn(),
	getSessionFromRequest: vi.fn(),
	loadUserSettingsSnapshotForPrincipal: vi.fn(),
	patchUserSettingsForPrincipal: vi.fn(),
}));

vi.mock("@/lib/auth/current-principal", () => ({
	getCurrentPrincipalId: mocks.getCurrentPrincipalId,
}));
vi.mock("@/lib/auth/session", () => ({
	clearSessionCookie: mocks.clearSessionCookie,
	invalidateRejectedSession: mocks.invalidateRejectedSession,
	getSessionFromRequest: mocks.getSessionFromRequest,
}));
vi.mock("@/lib/user-settings-server", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/user-settings-server")>()),
	loadUserSettingsSnapshotForPrincipal:
		mocks.loadUserSettingsSnapshotForPrincipal,
	patchUserSettingsForPrincipal: mocks.patchUserSettingsForPrincipal,
}));

import { GET, PATCH } from "@/app/%5Fhubuum-bff/settings/route";
import { UserSettingsServerError } from "@/lib/user-settings-server";

const request = new NextRequest("http://localhost/_hubuum-bff/settings");
function settingsRequest(method: "GET" | "PATCH", owner = "17") {
	return new NextRequest(request.url, {
		method,
		headers: {
			Origin: "http://localhost",
			"x-hubuum-settings-principal": owner,
		},
		body:
			method === "PATCH"
				? JSON.stringify({ updates: { "hubuum.theme": "dark" } })
				: undefined,
	});
}
const session = {
	createdAt: Date.now(),
	lastSeen: Date.now(),
	sid: "session-id",
	token: "backend-token",
	username: "admin",
};

describe("settings route authentication", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.getSessionFromRequest.mockResolvedValue(session);
		mocks.getCurrentPrincipalId.mockResolvedValue(17);
		mocks.loadUserSettingsSnapshotForPrincipal.mockResolvedValue({
			principalId: 17,
			schemaVersion: 1,
			settings: {},
		});
	});

	it("loads settings without repeating the session lookup", async () => {
		const response = await GET(request);

		expect(response.status).toBe(200);
		expect(mocks.getSessionFromRequest).toHaveBeenCalledOnce();
		expect(mocks.invalidateRejectedSession).not.toHaveBeenCalled();
		expect(mocks.clearSessionCookie).not.toHaveBeenCalled();
	});

	it("clears a stale cookie when no frontend session exists", async () => {
		mocks.getSessionFromRequest.mockResolvedValue(null);

		const response = await GET(request);

		expect(response.status).toBe(401);
		expect(mocks.invalidateRejectedSession).not.toHaveBeenCalled();
		expect(mocks.clearSessionCookie).toHaveBeenCalledWith(response, request);
	});

	it("does not clear a newer cookie from a tab using an old backend revision", async () => {
		mocks.getSessionFromRequest.mockResolvedValue(null);
		const stale = settingsRequest("GET");
		stale.headers.set("x-hubuum-backend-revision", "old");
		expect((await GET(stale)).status).toBe(401);
		expect(mocks.clearSessionCookie).not.toHaveBeenCalled();
	});

	it.each(["GET", "PATCH"] as const)(
		"rejects a stale tab's %s after an account switch",
		async (method) => {
			const handle = method === "GET" ? GET : PATCH;
			const response = await handle(settingsRequest(method, "42"));
			expect(response.status).toBe(409);
			expect(mocks.loadUserSettingsSnapshotForPrincipal).not.toHaveBeenCalled();
			expect(mocks.patchUserSettingsForPrincipal).not.toHaveBeenCalled();
			expect(mocks.invalidateRejectedSession).not.toHaveBeenCalled();
		},
	);

	it.each(["GET", "PATCH"] as const)(
		"keeps the session during a %s principal lookup outage",
		async (method) => {
			mocks.getCurrentPrincipalId.mockRejectedValueOnce(new Error("offline"));
			const handle = method === "GET" ? GET : PATCH;
			const response = await handle(settingsRequest(method));
			expect(response.status).toBe(503);
			expect(mocks.invalidateRejectedSession).not.toHaveBeenCalled();
			expect(mocks.clearSessionCookie).not.toHaveBeenCalled();
		},
	);

	it("invalidates the frontend session when the principal is rejected", async () => {
		mocks.getCurrentPrincipalId.mockResolvedValue(null);

		const response = await GET(request);

		expect(response.status).toBe(401);
		expect(mocks.invalidateRejectedSession).toHaveBeenCalledWith(session);
		expect(mocks.clearSessionCookie).toHaveBeenCalledWith(response, request);
	});

	it("invalidates the frontend session when settings return 401", async () => {
		mocks.loadUserSettingsSnapshotForPrincipal.mockRejectedValue(
			new UserSettingsServerError("Unauthorized", 401),
		);

		const response = await GET(request);

		expect(response.status).toBe(401);
		expect(mocks.invalidateRejectedSession).toHaveBeenCalledWith(session);
		expect(mocks.clearSessionCookie).toHaveBeenCalledWith(response, request);
	});
});

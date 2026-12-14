import { describe, expect, it, vi } from "vitest";
import { backendFetchRaw } from "@/lib/api/backend";
import { getCurrentPrincipalId } from "@/lib/auth/current-principal";

vi.mock("@/lib/api/backend", () => ({ backendFetchRaw: vi.fn() }));

describe("current principal lookup", () => {
	it("returns null only for rejected credentials", async () => {
		const rejected = Response.json({}, { status: 401 });
		vi.mocked(backendFetchRaw).mockResolvedValueOnce(rejected);
		await expect(getCurrentPrincipalId("token")).resolves.toBeNull();
		expect(rejected.bodyUsed).toBe(true);
	});

	it.each([200, 403, 429, 503])(
		"treats a missing identity on %s as unavailable",
		async (status) => {
			vi.mocked(backendFetchRaw).mockResolvedValueOnce(
				Response.json({}, { status }),
			);
			await expect(getCurrentPrincipalId("token")).rejects.toThrow();
		},
	);
});

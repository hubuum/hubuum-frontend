import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchSecurityDirectory } from "@/lib/api/security-directory";

const api = vi.hoisted(() => ({
	getApiV1IamUsers: vi.fn(),
	getApiV1IamServiceAccounts: vi.fn(),
	getApiV1IamGroups: vi.fn(),
	getApiV1Collections: vi.fn(),
}));
vi.mock("@/lib/api/generated/client", () => api);

function ok(data: unknown[], headers?: HeadersInit) {
	return { data, headers: new Headers(headers), status: 200 };
}

describe("security directory", () => {
	beforeEach(() => vi.resetAllMocks());

	it("distinguishes users in different scopes and service accounts", async () => {
		api.getApiV1IamUsers.mockResolvedValue(
			ok([
				{ id: 42, name: "alex", identity_scope: "local" },
				{ id: 73, name: "alex", identity_scope: "campus" },
			]),
		);
		api.getApiV1IamServiceAccounts.mockResolvedValue(
			ok([{ id: 56, name: "alex-backup" }], { "x-next-cursor": "more" }),
		);

		const directory = await fetchSecurityDirectory("principal", "alex");
		expect(directory.items).toEqual([
			{ id: 42, name: "local/alex", description: "User" },
			{ id: 73, name: "campus/alex", description: "User" },
			{ id: 56, name: "local/alex-backup", description: "Service account" },
		]);
		expect(directory.isPartial).toBe(true);
	});

	it("searches both directories by scope and numeric username even when one is unavailable", async () => {
		api.getApiV1IamUsers.mockResolvedValue(
			ok([{ id: 88, name: "42", identity_scope: "uio" }]),
		);
		api.getApiV1IamServiceAccounts.mockRejectedValue(new Error("Forbidden"));
		const result = await fetchSecurityDirectory("principal", "uio/42");
		for (const lookup of [
			api.getApiV1IamUsers,
			api.getApiV1IamServiceAccounts,
		]) {
			expect(lookup.mock.calls[0][0]).toMatchObject({
				identity_scope__iequals: "uio",
				name__icontains: "42",
				include_total: false,
			});
			expect(lookup.mock.calls[0][0]).not.toHaveProperty("id__in");
		}
		expect(result.items[0]).toMatchObject({ id: 88, name: "uio/42" });
		expect(result.unavailable).toMatch(/Service account/);
	});

	it("allows a scope-only group query without an empty name filter", async () => {
		api.getApiV1IamGroups.mockResolvedValue(
			ok([{ id: 3, groupname: "Ops", identity_scope: "uio" }]),
		);
		const result = await fetchSecurityDirectory("group", "uio/");
		const params = api.getApiV1IamGroups.mock.calls[0][0];
		expect(params).toMatchObject({
			identity_scope__iequals: "uio",
			include_total: false,
		});
		expect(params).not.toHaveProperty("name__icontains");
		expect(result.items[0]).toMatchObject({ id: 3, name: "uio/Ops" });
	});

	it("keeps slashes in collection names", async () => {
		api.getApiV1Collections.mockResolvedValue(
			ok([{ id: 7, name: "Lab/Network" }]),
		);
		const result = await fetchSecurityDirectory("collection", "Lab/Net");
		expect(api.getApiV1Collections).toHaveBeenCalledWith(
			expect.objectContaining({
				name__icontains: "Lab/Net",
				include_total: false,
			}),
			{ credentials: "include" },
		);
		expect(result.items[0]).toMatchObject({ id: 7, name: "Lab/Network" });
	});
});

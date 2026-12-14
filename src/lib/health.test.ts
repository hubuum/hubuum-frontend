import { describe, expect, it, vi } from "vitest";

import { checkReadiness } from "@/lib/health";

describe("checkReadiness", () => {
	it.each([true, false])(
		"serves setup only when Valkey is healthy: %s",
		async (healthy) => {
			const fetchImpl = vi.fn();
			const result = await checkReadiness({
				backendBaseUrl: null,
				fetchImpl,
				pingValkey: async () => {
					if (!healthy) throw new Error("unavailable");
				},
			});
			expect(result).toEqual({
				ready: healthy,
				dependencies: {
					backend: "not_configured",
					valkey: healthy ? "ok" : "error",
				},
			});
			expect(fetchImpl).not.toHaveBeenCalled();
		},
	);
	it("reports ready when the backend and configured Valkey are healthy", async () => {
		const response = Response.json({ ready: true });
		const fetchImpl = vi.fn(async () => response);
		const pingValkey = vi.fn(async () => undefined);

		const result = await checkReadiness({
			backendBaseUrl: "http://hubuum.test:8080",
			fetchImpl: fetchImpl as unknown as typeof fetch,
			pingValkey,
		});

		expect(result).toEqual({
			ready: true,
			dependencies: { backend: "ok", valkey: "ok" },
		});
		expect(fetchImpl).toHaveBeenCalledWith(
			new URL("http://hubuum.test:8080/readyz"),
			expect.objectContaining({ method: "GET", redirect: "error" }),
		);
		expect(response.bodyUsed).toBe(true);
		expect(pingValkey).toHaveBeenCalledOnce();
	});

	it("reports unavailable when Valkey is unhealthy", async () => {
		const result = await checkReadiness({
			backendBaseUrl: "http://hubuum.test:8080",
			fetchImpl: vi.fn(
				async () => new Response(null, { status: 200 }),
			) as unknown as typeof fetch,
			pingValkey: vi.fn(async () => {
				throw new Error("unavailable");
			}),
		});

		expect(result).toEqual({
			ready: false,
			dependencies: { backend: "ok", valkey: "error" },
		});
	});

	it("reports unavailable without exposing dependency errors", async () => {
		const result = await checkReadiness({
			backendBaseUrl: "http://hubuum.test:8080",
			fetchImpl: vi.fn(
				async () => new Response(null, { status: 503 }),
			) as unknown as typeof fetch,
			pingValkey: vi.fn(async () => {
				throw new Error("redis://user:secret@valkey:6379");
			}),
		});

		expect(result).toEqual({
			ready: false,
			dependencies: { backend: "error", valkey: "error" },
		});
		expect(JSON.stringify(result)).not.toContain("secret");
	});
});

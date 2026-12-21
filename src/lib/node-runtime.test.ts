import { afterEach, describe, expect, it, vi } from "vitest";

import { requireSupportedNode } from "@/lib/node-runtime";

describe("Node.js runtime requirements", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it.each(["26.0.0", "26.14.1", "26.15.0", "27.0.0-alpha.0.3.0"])(
		"exits on %s affected by CVE-2026-143945",
		(version) => {
			const error = vi.spyOn(console, "error").mockImplementation(() => {});
			vi.spyOn(process, "exit").mockImplementation((code) => {
				throw new Error(`exit ${code}`);
			});
			expect(() => requireSupportedNode(version)).toThrow("exit 1");
			expect(error).toHaveBeenCalledWith(expect.stringContaining(version));
		},
	);

	it.each(["24.24.0", "26.15.1", "26.16.0"])("accepts %s", (version) => {
		expect(() => requireSupportedNode(version)).not.toThrow();
	});
});

import { describe, expect, it } from "vitest";

import { normalizeReturnPath } from "@/lib/return-path";

describe("normalizeReturnPath", () => {
	it("keeps local paths, query strings, and fragments", () => {
		expect(normalizeReturnPath("/reports/7?object_id=9#result")).toBe(
			"/reports/7?object_id=9#result",
		);
	});

	it("rejects absolute, protocol-relative, and malformed targets", () => {
		expect(normalizeReturnPath("https://example.com/report")).toBe("/app");
		expect(normalizeReturnPath("//example.com/report")).toBe("/app");
		expect(normalizeReturnPath("reports/7")).toBe("/app");
		expect(normalizeReturnPath("http://[")).toBe("/app");
	});

	it.each([
		"/reports/..//example.test",
		"/%2e//example.test/path?tab=1",
		"/reports/../\\example.test",
		"//hubuum.invalid/path",
	])("rejects ambiguous redirects after URL normalization (%s)", (path) => {
		expect(normalizeReturnPath(path)).toBe("/app");
	});

	it("preserves local navigation with an embedded URL in a query", () => {
		expect(
			normalizeReturnPath("/a/../search?q=https://example.test/#hit"),
		).toBe("/search?q=https://example.test/#hit");
	});
});

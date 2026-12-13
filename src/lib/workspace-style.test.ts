import { describe, expect, it } from "vitest";

import { parseWorkspaceStyle, readableTint } from "@/lib/workspace-style";

describe("personal workspace style", () => {
	it("restores only valid fields and ignores unrelated or unsafe values", () => {
		expect(parseWorkspaceStyle(null)).toEqual({});
		expect(parseWorkspaceStyle("no")).toEqual({});
		expect(
			parseWorkspaceStyle(
				JSON.stringify({
					accent: "#1ED5a9",
					navigation: "url(https://example.com)",
					headings: "serif",
					striped: true,
					radius: 0,
					peekWidth: 48,
					css: "display:none",
				}),
			),
		).toEqual({
			accent: "#1ed5a9",
			headings: "serif",
			striped: true,
			radius: 0,
			peekWidth: 48,
		});
		expect(
			parseWorkspaceStyle(
				JSON.stringify({
					accent: "#111",
					headings: "unknown",
					radius: -1,
					peekWidth: 90,
					striped: "true",
				}),
			),
		).toEqual({});
	});

	it("preserves usable colors and constrains very bright and very dark choices", () => {
		expect(readableTint("#123456", "light")).toBe("#123456");
		expect(readableTint("#ffffff", "light")).toBe("#5c5c5c");
		expect(readableTint("#ffffff", "navigation")).toBe("#525252");
		expect(readableTint("#000000", "dark")).toBe("#b8b8b8");
	});
});

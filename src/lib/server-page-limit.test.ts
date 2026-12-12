import { describe, expect, it } from "vitest";

import {
	MAX_PAGE_LIMIT_SENTINEL,
	objectPageSizes,
	resolveServerPageLimit,
	V0_0_2_PAGE_LIMIT_FALLBACK,
} from "@/lib/server-page-limit";

describe("server page limits", () => {
	it("leaves explicit page sizes unchanged", () => {
		expect(resolveServerPageLimit(50)).toBe(50);
	});

	it("uses the v0.0.2 fallback for MAX", () => {
		expect(resolveServerPageLimit(MAX_PAGE_LIMIT_SENTINEL)).toBe(
			V0_0_2_PAGE_LIMIT_FALLBACK,
		);
	});

	it("prefers a future advertised server cap", () => {
		expect(resolveServerPageLimit(MAX_PAGE_LIMIT_SENTINEL, 500)).toBe(500);
	});

	it("offers a shared view's custom size and only one choice at the maximum", () => {
		expect(objectPageSizes(75, 250)).toEqual({
			sizes: [25, 50, 75, 100],
			maximum: 250,
			value: 75,
			limit: 75,
		});
		expect(objectPageSizes(100, 50)).toEqual({
			sizes: [25],
			maximum: 50,
			value: MAX_PAGE_LIMIT_SENTINEL,
			limit: 50,
		});
	});

	it("keeps MAX dynamic and uses the server limit for requests", () => {
		expect(objectPageSizes(MAX_PAGE_LIMIT_SENTINEL, 500)).toEqual({
			sizes: [25, 50, 100, 250],
			maximum: 500,
			value: MAX_PAGE_LIMIT_SENTINEL,
			limit: 500,
		});
		expect(objectPageSizes(MAX_PAGE_LIMIT_SENTINEL, null).limit).toBe(250);
	});
});

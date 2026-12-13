import { describe, expect, it } from "vitest";
import {
	PORTABLE_USER_SETTING_KEYS,
	isUserSettingKey,
} from "@/lib/user-settings-types";
import {
	paneBounds,
	paneShare,
	parseWorkbenchView,
	updateWorkbenchView,
} from "@/lib/workbench-layout";

describe("workbench preferences", () => {
	it("groups records by view while keeping lists and subviews independent", () => {
		const workbenchViewKey = PORTABLE_USER_SETTING_KEYS.workbenchView;
		expect(workbenchViewKey("/objects/42/17/")).toBe(
			"hubuum.workbench:/objects/:id/:id",
		);
		expect(isUserSettingKey(workbenchViewKey("/objects/42/17/"))).toBe(true);
		expect(isUserSettingKey(workbenchViewKey("/search?q=test"))).toBe(false);
		expect(workbenchViewKey("/admin/users/7")).toBe(
			workbenchViewKey("/admin/users/31"),
		);
		expect(workbenchViewKey("/classes/2")).not.toBe(
			workbenchViewKey("/classes"),
		);
		expect(workbenchViewKey("/classes/2/history")).not.toBe(
			workbenchViewKey("/classes/2"),
		);
	});

	it("preserves the other pane on changes and removes empty overrides", () => {
		let raw = updateWorkbenchView(null, {
			split: 53.8,
			inspector: 72,
			wide: true,
		});
		raw = updateWorkbenchView(raw, { wide: false, inspector: undefined });
		expect(parseWorkbenchView(raw)).toEqual({ split: 53.8 });
		expect(updateWorkbenchView(raw, { split: undefined })).toBeNull();
	});

	it("drops invalid settings and accepts only recognized view options", () => {
		for (const raw of [null, "{", "null", "1", "[]"]) {
			expect(parseWorkbenchView(raw)).toEqual({});
		}
		expect(
			parseWorkbenchView(
				JSON.stringify({
					layout: "grid",
					inspector: "10px",
					selected: 5,
					filtersHidden: true,
					split: -1,
					expanded: "true",
					history: 105,
					focused: true,
				}),
			),
		).toEqual({ filtersHidden: true, focused: true });
	});

	it("bounds both panes for the current viewport while preserving a wider split", () => {
		const desktop = paneBounds(1600, 320, 336);
		const small = paneBounds(900, 320, 336);
		expect(paneShare(15, desktop)).toBe(20);
		expect(paneShare(85, desktop)).toBe(79);
		expect(paneShare(72.14, small)).toBe(62.6);
		expect(paneShare(72.14, desktop)).toBe(72.1);
		expect(paneBounds(480, 320, 336)).toEqual({ min: 45, max: 55 });
	});
});

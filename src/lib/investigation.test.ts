import { expect, it } from "vitest";
import {
	appendStep,
	inventoryLayout,
	readStringList,
	MAX_TRAIL,
	parseDestination,
	parseTrail,
	readBookmarks,
	type Step,
	trailHref,
	viewHref,
} from "@/lib/investigation";

const start: Step = {
	resource: { type: "object", classId: 1, objectId: 2 },
	name: "Restricted name",
};
const end: Step = { resource: { type: "collection", collectionId: 3 } };
it("uses the account layout unless an inventory link explicitly overrides it", () => {
	expect(inventoryLayout(null)).toBe("workbench");
	expect(inventoryLayout("invalid", "ledger")).toBe("ledger");
	expect(inventoryLayout("trail", "ledger")).toBe("trail");
	expect(
		viewHref(new URLSearchParams("classId=2&layout=ledger&cursor=old")),
	).toBe("/objects?classId=2&layout=ledger");
	expect(viewHref(new URLSearchParams("classId=2&layout=bogus"))).toBe(
		"/objects?classId=2",
	);
});
it("keeps a bounded ordered trail and shares IDs with the precise instant", () => {
	const steps = appendStep(appendStep([start], start), end);
	const at = "2026-01-01T01:02:03.000123Z";
	const href = trailHref(steps, at);
	expect(href).not.toContain("Restricted");
	expect(parseTrail(new URL(href, "http://localhost").searchParams)).toEqual({
		trail: [{ resource: start.resource }, end],
		at,
	});
	expect(appendStep(Array(MAX_TRAIL).fill(start), end)).toHaveLength(MAX_TRAIL);
});
it("rejects malformed and external destinations instead of navigating to them", () => {
	for (const url of [
		"//outside.example",
		"javascript:alert(1)",
		"/classes/1/edit",
		"/objects/1",
		"/objects/01/2",
		"/collections/0",
		"/classes/9007199254740992",
	]) {
		expect(parseDestination(url)).toBeNull();
		expect(
			readBookmarks(JSON.stringify([{ href: url, name: "x", pinned: true }])),
		).toEqual([]);
	}
	expect(
		parseTrail(new URLSearchParams({ step: "/classes/1", asOf: "invalid" })),
	).toBeNull();
	expect(readStringList('["x",5]')).toBeNull();
});
it("keeps grouping order and drops one-off actions and page cursors from views", () => {
	const href = viewHref(
		new URLSearchParams(
			"classId=12&groupBy=first&groupBy=second&create=1&cursor=old&aggregateCursor=old&columns=%5B%5D",
		),
	);
	expect(href).toBe(
		"/objects?classId=12&groupBy=first&groupBy=second&columns=%5B%5D",
	);
	const saved = { name: "View", href, pinned: false };
	expect(readBookmarks(JSON.stringify([saved]))).toEqual([saved]);
});

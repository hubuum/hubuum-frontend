import type { ResourceEventScope } from "@/lib/api/events";
import type { HubuumObject } from "@/lib/api/generated/models";
import { historyInstant, resourceHref } from "@/lib/resource-history";

export type Resource = ResourceEventScope;
export type Step = { resource: Resource; name?: string };

export function objectResource(
	item: Pick<HubuumObject, "id" | "hubuum_class_id">,
): Resource {
	return { type: "object", classId: item.hubuum_class_id, objectId: item.id };
}

export function resourceId(item: Resource) {
	return item.type === "object"
		? item.objectId
		: item.type === "collection"
			? item.collectionId
			: item.classId;
}

export function destination(item: Resource) {
	return item.type === "collection"
		? `/collections/${item.collectionId}`
		: resourceHref(item);
}

export function parseDestination(path: string): Resource | null {
	const match =
		/^\/(collections|classes|objects)\/([1-9]\d*)(?:\/([1-9]\d*))?$/.exec(path);
	if (!match || !Number.isSafeInteger(Number(match[2]))) return null;
	const id = Number(match[2]);
	if (match[1] === "objects")
		return Number.isSafeInteger(Number(match[3]))
			? { type: "object", classId: id, objectId: Number(match[3]) }
			: null;
	if (match[3]) return null;
	return match[1] === "classes"
		? { type: "class", classId: id }
		: { type: "collection", collectionId: id };
}

export const MAX_SELECTED_DATA_COLUMNS = 6;
export const MAX_TRAIL = 32;
export function appendStep(trail: Step[], step: Step): Step[] {
	const previous = trail.at(-1);
	if (previous && destination(previous.resource) === destination(step.resource))
		return trail;
	return [...trail, step].slice(-MAX_TRAIL);
}

export function trailHref(trail: Step[], at?: string) {
	const params = new URLSearchParams();
	for (const step of trail) params.append("step", destination(step.resource));
	if (at) params.set("asOf", at);
	return `/app?${params}`;
}

export function parseTrail(params: URLSearchParams) {
	const paths = params.getAll("step");
	const at = params.get("asOf") ?? undefined;
	if (
		!paths.length ||
		paths.length > MAX_TRAIL ||
		(at !== undefined && historyInstant(at) === null)
	)
		return null;
	const trail: Step[] = [];
	for (const path of paths) {
		const resource = parseDestination(path);
		if (!resource) return null;
		trail.push({ resource });
	}
	return { trail, at };
}

export type Bookmark = { name: string; href: string; pinned: boolean };

export const INVENTORY_LAYOUTS = ["workbench", "ledger", "trail"] as const;
export type InventoryLayout = (typeof INVENTORY_LAYOUTS)[number];

export function inventoryLayout(
	value: string | null,
	fallback: InventoryLayout = "workbench",
): InventoryLayout {
	return INVENTORY_LAYOUTS.find((layout) => value === layout) ?? fallback;
}

const viewKeys = new Set([
	"classId",
	"search",
	"objectFilters",
	"groupBy",
	"aggregate",
	"groupSort",
	"aggregateView",
	"sort",
	"limit",
	"columns",
	"raw",
	"hidden",
	"columnSort",
	"layout",
]);
export function viewHref(params: URLSearchParams) {
	const clean = new URLSearchParams();
	for (const [key, value] of params)
		if (
			viewKeys.has(key) &&
			(key !== "layout" || inventoryLayout(value) === value)
		)
			clean.append(key, value);
	return `/objects?${clean}`;
}

export function readBookmarks(raw: string | null): Bookmark[] {
	try {
		const entries: unknown = JSON.parse(raw ?? "[]");
		if (!Array.isArray(entries)) return [];
		return entries.filter((entry): entry is Bookmark => {
			if (
				!entry ||
				typeof entry.name !== "string" ||
				!entry.name.trim() ||
				typeof entry.pinned !== "boolean" ||
				typeof entry.href !== "string"
			)
				return false;
			const params = new URLSearchParams(
				entry.href.slice(entry.href.indexOf("?") + 1),
			);
			const shared = parseTrail(params);
			return shared
				? entry.href === trailHref(shared.trail, shared.at)
				: /^[1-9]\d*$/.test(params.get("classId") ?? "") &&
						entry.href === viewHref(params);
		});
	} catch {
		return [];
	}
}

export function readStringList(raw: string | null): string[] | null {
	if (!raw) return null;
	try {
		const parsed: unknown = JSON.parse(raw);
		if (
			Array.isArray(parsed) &&
			parsed.every((id) => typeof id === "string" && id.length <= 1024)
		)
			return [...new Set<string>(parsed)];
	} catch {
		/* Ignore invalid view controls. */
	}
	return null;
}

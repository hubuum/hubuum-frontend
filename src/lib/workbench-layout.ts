import { INVENTORY_LAYOUTS, type InventoryLayout } from "@/lib/investigation";

export type WorkbenchView = {
	layout?: InventoryLayout;
	// Percent of the usable two-column width occupied by the left pane.
	inspector?: number;
	split?: number;
	history?: number;
	expanded?: boolean;
	wide?: boolean;
	filtersHidden?: boolean;
	builderHidden?: boolean;
	focused?: boolean;
	fullTable?: boolean;
	section?: string;
};

function validView(value: unknown): WorkbenchView {
	const view: WorkbenchView = {};
	if (!value || typeof value !== "object" || Array.isArray(value)) return view;
	const data = value as Record<string, unknown>;
	for (const layout of INVENTORY_LAYOUTS) {
		if (data.layout === layout) view.layout = layout;
	}
	for (const key of ["inspector", "split", "history"] as const) {
		const share = data[key];
		if (typeof share === "number" && share > 0 && share < 100)
			view[key] = share;
	}
	if (typeof data.section === "string" && data.section.length <= 64)
		view.section = data.section;
	for (const key of [
		"fullTable",
		"wide",
		"expanded",
		"filtersHidden",
		"builderHidden",
		"focused",
	] as const) {
		if (data[key] === true) view[key] = true;
	}
	return view;
}

export function parseWorkbenchView(raw: string | null): WorkbenchView {
	if (!raw) return {};
	try {
		return validView(JSON.parse(raw));
	} catch {
		return {};
	}
}

export function updateWorkbenchView(
	raw: string | null,
	changes: WorkbenchView,
) {
	const next = validView({ ...parseWorkbenchView(raw), ...changes });
	return Object.keys(next).length ? JSON.stringify(next) : null;
}

// Clamp for this viewport only. A temporarily narrow window must never
// replace a split chosen on a larger display.
export function paneBounds(
	width: number,
	leftMinimum: number,
	rightMinimum: number,
) {
	const min = Math.min(45, Math.ceil((1000 * leftMinimum) / width) / 10);
	const max =
		(1000 - Math.min(450, Math.ceil((1000 * rightMinimum) / width))) / 10;
	return { min, max };
}

export function paneShare(
	value: number,
	{ min, max }: ReturnType<typeof paneBounds>,
) {
	return Math.max(min, Math.min(max, Math.round(value * 10) / 10));
}

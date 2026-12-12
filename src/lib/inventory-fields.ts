import type {
	ComputedObjectScopesResponse,
	HubuumObject,
} from "@/lib/api/generated/models";
import { getObjectDataValue } from "@/lib/object-data-editing";
import {
	flattenObjectPropertyEntries,
	type ObjectPropertyEntry,
} from "@/lib/object-property-entries";
import {
	exactFilterPattern,
	getObjectServerFilterIdentity,
	isJsonFilterInteger,
	MAX_OBJECT_SERVER_FILTERS,
	normalizeObjectServerFilter,
	OBJECT_SERVER_FILTERS_QUERY_KEY,
	type ObjectServerFilterOperator,
	parseObjectServerFilters,
	serializeObjectServerFilters,
	toServerFilterDataPath,
} from "@/lib/object-server-filters";

export type Field = {
	path: string[];
	label: string;
	value: unknown;
	computed?: {
		scope: "shared" | "personal";
		key: string;
		resultType: import("@/lib/object-server-filters").ObjectComputedResultType;
	};
};

export function fieldFilter(
	params: URLSearchParams,
	field: Field,
	exclude = false,
	range?: [number, number],
) {
	const filters = parseObjectServerFilters(
		params.get(OBJECT_SERVER_FILTERS_QUERY_KEY),
	);
	const path = toServerFilterDataPath(field.path);
	let operator: ObjectServerFilterOperator = exclude ? "not_equals" : "equals";
	let value = String(field.value);
	if (range) {
		if (!field.computed && !range.every(isJsonFilterInteger)) return null;
		operator = "between";
		value = range.join(",");
	} else if (field.value === null) {
		operator = exclude ? "not_is_null" : "is_null";
		value = field.computed ? "true" : "";
	} else if (
		!field.computed &&
		typeof field.value === "number" &&
		!isJsonFilterInteger(field.value)
	) {
		// A JSON number can have trailing zeros in storage, unlike a version string.
		operator = exclude ? "not_regex" : "regex";
		value = exactFilterPattern(field.value);
	}
	if (
		(!path && !field.computed) ||
		value !== value.trim() ||
		(!range && field.value !== null && typeof field.value === "object")
	)
		return null;
	const filter = normalizeObjectServerFilter(
		field.computed
			? {
					field: "computed",
					computedKey: field.computed.key,
					computedScope: field.computed.scope,
					computedResultType: field.computed.resultType,
					operator,
					value,
				}
			: { field: "json_data", path, operator, value },
	);
	if (!filter) return null;
	const identity = getObjectServerFilterIdentity(filter);
	if (
		filters.some((item) => getObjectServerFilterIdentity(item) === identity)
	) {
		return params.get(OBJECT_SERVER_FILTERS_QUERY_KEY);
	}
	if (filters.length >= MAX_OBJECT_SERVER_FILTERS) return null;
	const serialized = serializeObjectServerFilters([...filters, filter]);
	if (parseObjectServerFilters(serialized).length !== filters.length + 1)
		return null;
	return serialized;
}

export type Bucket = {
	value: unknown;
	count: number;
	range?: [number, number];
};
export function distribution(
	values: unknown[],
	computed?: Field["computed"],
): Bucket[] {
	const counts = new Map<string, Bucket>();
	for (const value of values) {
		if (value === undefined || (value !== null && typeof value === "object"))
			continue;
		const key = JSON.stringify(value);
		const bucket = counts.get(key) ?? { value, count: 0 };
		bucket.count++;
		counts.set(key, bucket);
	}
	const buckets = [...counts.values()];
	if (buckets.every((bucket) => typeof bucket.value === "number")) {
		buckets.sort((a, b) => Number(a.value) - Number(b.value));
		if (
			buckets.length <= 8 ||
			(!computed &&
				!buckets.every((bucket) => isJsonFilterInteger(Number(bucket.value))))
		)
			return buckets;
		const min = Number(buckets[0].value);
		const max = Number(buckets.at(-1)?.value);
		const bins = new Map<number, Bucket>();
		for (const bucket of buckets) {
			const number = Number(bucket.value);
			const index = Math.min(7, Math.floor(((number - min) / (max - min)) * 8));
			const bin: Bucket = bins.get(index) ?? {
				value: number,
				count: 0,
				range: [number, number],
			};
			if (bin.range) bin.range[1] = number;
			bin.count += bucket.count;
			bins.set(index, bin);
		}
		return [...bins.values()];
	}
	return buckets.sort((a, b) => b.count - a.count);
}

export function bucketLabel(bucket: Bucket) {
	return bucket.range ? bucket.range.join(" – ") : JSON.stringify(bucket.value);
}

export type ComparisonRow = {
	id: string;
	label: string;
	property?: ObjectPropertyEntry;
	values: unknown[];
	volatile: boolean;
};
export function compareObjects(
	objects: (HubuumObject & { computed?: ComputedObjectScopesResponse })[],
) {
	const metadata = [
		"description",
		"collection_id",
		"revision",
		"created_at",
		"updated_at",
	] as const;
	const rows: ComparisonRow[] = metadata.map((key) => ({
		id: key,
		label: key.replaceAll("_", " "),
		values: objects.map((item) => item[key]),
		volatile: key === "revision" || key.endsWith("_at"),
	}));
	const paths = new Map<string, ComparisonRow>();
	let truncated = false;
	for (const [index, item] of objects.entries()) {
		for (const scope of ["shared", "personal"] as const) {
			const computed = item.computed?.[scope];
			if (!computed) continue;
			for (const [key, value] of Object.entries(computed.values)) {
				const id = `computed:${scope}:${key}`;
				const row = paths.get(id) ?? {
					id,
					label: `${scope} · ${key}`,
					values: Array(objects.length).fill(undefined),
					volatile: false,
				};
				row.values[index] = value;
				paths.set(id, row);
			}
		}
		const fields = flattenObjectPropertyEntries(item.data);
		truncated ||= fields.truncated;
		for (const entry of fields.entries) {
			const row = paths.get(entry.id) ?? {
				id: entry.id,
				label: entry.label,
				property: entry,
				values: Array(objects.length).fill(undefined),
				volatile:
					/(^|[._])(timestamp|last_seen|last_modified|updated_at|created_at|revision)$/i.test(
						entry.label,
					),
			};
			row.values[index] = getObjectDataValue(item.data, entry.segments).value;
			paths.set(entry.id, row);
		}
	}
	return { rows: rows.concat([...paths.values()]), truncated };
}

export function differs(row: ComparisonRow) {
	return row.values.some(
		(value) => JSON.stringify(value) !== JSON.stringify(row.values[0]),
	);
}

function previewIdentityValues(item: HubuumObject) {
	const name = item.name.trim().toLowerCase();
	const description = item.description.trim().toLowerCase();
	const values = new Set([name, description]);
	// Host summaries commonly use "host.domain (address)". Match whole
	// components so partial strings like a model number don't disappear.
	const hostname = /^([a-z0-9_-]+)\.(?:[a-z0-9_-]+\.)*[a-z][a-z0-9-]*\.?$/.exec(
		name,
	);
	if (hostname) values.add(hostname[1]);
	const summary = /^(.+?)\s+\(([^()]+)\)$/.exec(description);
	if (summary && values.has(summary[1])) values.add(summary[2].trim());
	values.delete("");
	return values;
}

export function unusualFields(item: HubuumObject, sample: HubuumObject[]) {
	const peers = sample.filter(
		(other) =>
			other.id !== item.id && other.hubuum_class_id === item.hubuum_class_id,
	);
	const { rows, truncated } = compareObjects([item, ...peers]);
	const identity = previewIdentityValues(item);
	const entries: ObjectPropertyEntry[] = [];
	for (const { property, values, volatile } of rows) {
		if (!property || volatile || !peers.length) continue;
		if (
			typeof values[0] === "string" &&
			identity.has(values[0].trim().toLowerCase())
		)
			continue;
		const current = JSON.stringify(values[0]);
		if (values.slice(1).some((value) => JSON.stringify(value) === current))
			continue;
		if (values[0] === undefined) {
			// A peer supplied this path. Don't show its value or mistake a field
			// beyond the current object's flattening limit for a missing field.
			if (getObjectDataValue(item.data, property.segments).found) continue;
			entries.push({ ...property, value: "Missing" });
		} else {
			entries.push(property);
		}
	}
	return { peers: peers.length, truncated, entries };
}

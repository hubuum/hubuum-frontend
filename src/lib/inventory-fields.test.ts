import { expect, it } from "vitest";
import {
	compareObjects,
	differs,
	distribution,
	fieldFilter,
	unusualFields,
} from "@/lib/inventory-fields";
import {
	appendObjectServerFilters,
	parseObjectServerFilters,
	serializeObjectServerFilters,
} from "@/lib/object-server-filters";

function object(id: number, data: unknown) {
	return {
		id,
		data,
		hubuum_class_id: 4,
		collection_id: 2,
		name: String(id),
		description: "",
		revision: id,
		created_at: "",
		updated_at: "",
	};
}
it("preserves nested types, literal dots, missing values and volatile fields", () => {
	const sample = [
		object(1, { "a.b": null, a: { b: "1" }, items: [false] }),
		object(2, { a: { b: 1 }, items: [false] }),
	];
	const result = compareObjects(sample);
	const changed = result.rows.filter((row) => !row.volatile && differs(row));
	expect(changed.map((row) => row.values)).toEqual([
		["1", 1],
		[null, undefined],
	]);
	expect(changed.map((row) => row.label)).toEqual(["a.b", "a\\.b"]);
	expect(unusualFields(sample[0], sample).peers).toBe(1);
});
it("keeps computed values separate from identically named object data", () => {
	const objects = [2, 3].map((value, id) => ({
		...object(id, { cost: 2 }),
		computed: {
			shared: {
				values: { cost: value },
				errors: {},
				revision: 1,
				materialization_stale: false,
			},
			personal: { values: { cost: 0 }, errors: {} },
		},
	}));
	expect(
		compareObjects(objects)
			.rows.filter(differs)
			.filter((row) => !row.volatile)
			.map((row) => row.id),
	).toEqual(["computed:shared:cost"]);
});

it("shows only the selected object's unique values and marks missing fields", () => {
	const host = object(1, {
		facts: { os: "Linux", cores: 12, updated_at: "now" },
	});
	const peer = object(2, {
		facts: { os: "Linux", cores: 16, serial: "peer-id" },
	});
	const result = unusualFields(host, [
		host,
		peer,
		{ ...host, id: 3, hubuum_class_id: 9 },
	]);
	expect(result.peers).toBe(1);
	expect(result.entries.map(({ label, value }) => [label, value])).toEqual([
		["facts.cores", "12"],
		["facts.serial", "Missing"],
	]);
	expect(unusualFields(host, [host]).entries).toEqual([]);
});

it("omits values already given by the object name and description from unusual fields", () => {
	const host = {
		...object(1, {
			facts: {
				identity: { fqdn: "node-1.example.org", hostname: "NODE-1" },
				ip: "192.0.2.11",
			},
			fleet: { computer_name: " node-1.example.org " },
			label: "Node-1.example.org (192.0.2.11)",
			name: "team0",
			otherAddress: "192.0.2.1",
			serial: "node-1-123",
			cores: 1,
		}),
		name: "Node-1.example.org",
		description: "Node-1.example.org (192.0.2.11)",
	};
	const sample = [object(2, { owner: "Someone" })];
	expect(
		unusualFields(host, sample).entries.map((entry) => entry.label),
	).toEqual(["cores", "name", "otherAddress", "serial", "owner"]);
	expect(
		compareObjects([host, ...sample]).rows.some(
			(row) => row.label === "facts.identity.fqdn",
		),
	).toBe(true);
});

it("matches full descriptions without treating individual words or empty strings as identity", () => {
	const current = {
		...object(1, {
			notes: "Secondary rack",
			status: "secondary",
			count: 1,
			blank: "",
		}),
		description: " secondary RACK ",
	};
	const sample = [object(2, { notes: "Main rack" })];
	expect(
		unusualFields(current, sample).entries.map((entry) => entry.label),
	).toEqual(["blank", "count", "status"]);
	expect(
		unusualFields({ ...current, description: "" }, sample).entries,
	).toHaveLength(4);
});

it("does not flag a field outside the preview limit as missing", () => {
	const data = Object.fromEntries(
		Array.from({ length: 200 }, (_, i) => [`a${i}`, i]),
	);
	const host = object(1, { ...data, z: "present" });
	const result = unusualFields(host, [object(2, { z: "peer" })]);
	expect(result.truncated).toBe(true);
	expect(result.entries.some((entry) => entry.label === "z")).toBe(false);
});

it("counts scalar categories without conflating types and bins observed numeric ranges", () => {
	expect(distribution([null, undefined, "1", 1, false, false, {}])).toEqual([
		{ value: false, count: 2 },
		{ value: null, count: 1 },
		{ value: "1", count: 1 },
		{ value: 1, count: 1 },
	]);
	const buckets = distribution(Array.from({ length: 25 }, (_, i) => i - 12));
	expect(buckets).toHaveLength(8);
	expect(buckets[0].range?.[0]).toBe(-12);
	expect(buckets[7].range?.[1]).toBe(12);
	expect(buckets.reduce((sum, bucket) => sum + bucket.count, 0)).toBe(25);
});
it("passes field filters through Hubuum's server grammar and limits", () => {
	const params = new URLSearchParams();
	const field = { label: "Mode", path: ["items", "[1]", "mode"], value: false };
	expect(parseObjectServerFilters(fieldFilter(params, field, true))).toEqual([
		{
			field: "json_data",
			path: ["items", "1", "mode"],
			value: "false",
			operator: "not_equals",
		},
	]);
	expect(
		parseObjectServerFilters(fieldFilter(params, { ...field, value: null }))[0]
			.operator,
	).toBe("is_null");
	expect(fieldFilter(params, { ...field, path: ["key.with.dot"] })).toBeNull();
	expect(fieldFilter(params, { ...field, value: " padded " })).toBeNull();
	params.set(
		"objectFilters",
		JSON.stringify(
			Array.from({ length: 8 }, (_, i) => ({
				field: "name",
				operator: "contains",
				value: String(i),
			})),
		),
	);
	expect(fieldFilter(params, field)).toBeNull();
});

it("normalizes duplicate filters in shared links and avoids adding a field twice", () => {
	const field = { label: "Version", path: ["os", "version"], value: "8.10" };
	const filter = {
		field: "json_data",
		operator: "equals",
		path: field.path,
		value: field.value,
	} as const;
	const other = { ...filter, path: ["software", "version"] };
	const repeated = [filter, filter, other];
	const serialized = serializeObjectServerFilters(repeated);
	expect(JSON.parse(serialized)).toEqual([filter, other]);
	expect(parseObjectServerFilters(JSON.stringify(repeated))).toEqual([
		filter,
		other,
	]);
	expect(
		fieldFilter(new URLSearchParams({ objectFilters: serialized }), field),
	).toBe(serialized);
});

it("distinguishes version strings from decimal JSON numbers and typed computed fields", () => {
	const field = { label: "Version", path: ["version"], value: "8.10" };
	const computed = {
		scope: "shared",
		key: "price",
		resultType: "number",
	} as const;
	const params = new URLSearchParams();
	for (const item of [
		field,
		{ ...field, value: 8.1 },
		{ ...field, value: 8.1, computed },
	]) {
		const query = fieldFilter(new URLSearchParams(), item, true);
		appendObjectServerFilters(params, parseObjectServerFilters(query));
	}
	expect([...params]).toEqual([
		["json_data__not_regex", "version=^8\\.10$"],
		["json_data__not_regex", "version=^8\\.10*$"],
		["computed.shared.price__not_equals", "8.1"],
	]);
	const decimals = Array.from({ length: 10 }, (_, i) => i + 0.1);
	expect(distribution(decimals).every((bucket) => !bucket.range)).toBe(true);
	expect(distribution(decimals, computed)).toHaveLength(8);
});

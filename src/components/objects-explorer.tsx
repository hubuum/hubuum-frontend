"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
	FormEvent,
	Fragment,
	type KeyboardEvent as ReactKeyboardEvent,
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { DirectoryIdField } from "@/components/directory-id-field";
import { CreateModal } from "@/components/create-modal";
import {
	ColumnFilter,
	FieldValue,
	LoadedObjects,
} from "@/components/field-actions";
import {
	PeekButton,
	SaveInvestigation,
	useInvestigation,
	useInventoryWorkspace,
} from "@/components/investigations";
import {
	MAX_SELECTED_DATA_COLUMNS,
	readStringList,
	objectResource,
	viewHref,
} from "@/lib/investigation";
import { EmptyState } from "@/components/empty-state";
import { ObjectAggregateCount } from "@/components/object-aggregate-count";
import { ObjectAggregateTree } from "@/components/object-aggregate-tree";
import {
	type ObjectAggregateMeasureField,
	type ObjectAggregateMeasureSelection,
	type ObjectGroupingField,
	ObjectGroupingMenu,
} from "@/components/object-grouping-menu";
import { ObjectServerFilterMenu } from "@/components/object-server-filter-menu";
import { ResourceIndexHeading } from "@/components/resource-index-heading";
import { ResourcePicker } from "@/components/resource-picker";
import { TableExportMenu } from "@/components/table-export-menu";
import { TableFind } from "@/components/table-find";
import { TablePagination } from "@/components/table-pagination";
import { TableQueryStatus } from "@/components/table-query-status";
import {
	CLASS_OBJECT_SAMPLES_GC_TIME,
	CLASS_OBJECT_SAMPLES_STALE_TIME,
	classObjectSamplesQueryKey,
	fetchClassObjectSamples,
	fetchObjectsByClass,
} from "@/lib/api/class-objects";
import { fetchClientPaginationConfig } from "@/lib/api/client-config";
import {
	fetchPersonalComputedFields,
	fetchSharedComputedFields,
} from "@/lib/api/computed-fields";
import { getApiErrorMessage } from "@/lib/api/errors";
import { deleteApiV1ClassesByClassIdByObjectId } from "@/lib/api/generated/client";
import type {
	Collection,
	ComputedFieldErrorResponse,
	HubuumObjectComputedResponse,
	NewHubuumObject,
	ObjectAggregateRow,
} from "@/lib/api/generated/models";
import {
	fetchAllObjectAggregates,
	fetchObjectAggregates,
	type ObjectAggregateSort,
} from "@/lib/api/object-aggregates";
import {
	fetchClassesByIds,
	fetchCollectionDirectory,
	fetchCollectionsByIds,
} from "@/lib/api/resource-directory";
import { useConfirm } from "@/lib/confirm-context";
import {
	DESELECT_ALL_EVENT,
	OPEN_CREATE_EVENT,
	type OpenCreateEventDetail,
	SELECT_ALL_EVENT,
	SELECTION_STATE_EVENT,
} from "@/lib/create-events";
import { getDataColumnHeadings } from "@/lib/data-column-headings";
import {
	OBJECT_AGGREGATION_QUERY_KEYS,
	parseObjectAggregationView,
} from "@/lib/object-aggregation-view";
import { buildObjectCreateDataModel } from "@/lib/object-create-data";
import {
	getObjectCreateLabel,
	getObjectCreationLabel,
	getSingularObjectClassName,
} from "@/lib/object-create-label";
import {
	formatObjectAggregateDimension,
	formatObjectAggregateMeasure,
	formatObjectAggregateMeasureLabel,
	groupObjectRows,
	type ObjectGroupSort,
} from "@/lib/object-grouping";
import {
	resolveObjectServerFilterComputedFields,
	resolveObjectServerFilterDataFields,
} from "@/lib/object-server-filter-fields";
import {
	getObjectServerFilterIdentity,
	getObjectServerFilterLabel,
	OBJECT_SERVER_FILTERS_QUERY_KEY,
	type ObjectComputedResultType,
	type ObjectServerFilter,
	parseObjectServerFilters,
	serializeObjectServerFilters,
	toServerFilterDataPath,
} from "@/lib/object-server-filters";
import {
	matchesFreeTextSearch,
	normalizeSearchTerm,
} from "@/lib/resource-search";
import { buildResourceSummary } from "@/lib/resource-summary";
import {
	MAX_PAGE_LIMIT_SENTINEL,
	objectPageSizes,
} from "@/lib/server-page-limit";
import type { TableExportColumn, TableExportView } from "@/lib/table-export";
import { useToast } from "@/lib/toast-context";
import { useCursorPagination } from "@/lib/use-cursor-pagination";
import { useDirectorySearch } from "@/lib/use-directory-search";
import { useEscapeToCancel } from "@/lib/use-escape-to-cancel";
import { useTableMenuPosition } from "@/lib/use-table-menu-position";
import { useResizableTable } from "@/lib/use-resizable-table";
import { useShiftSelect } from "@/lib/use-shift-select";
import { useTableKeyboardNav } from "@/lib/use-table-keyboard-nav";
import { useTableSort } from "@/lib/use-table-sort";
import {
	isUserSettingsSyncInitialized,
	writeUserSetting,
} from "@/lib/user-settings-client";
import { PORTABLE_USER_SETTING_KEYS } from "@/lib/user-settings-types";
import { updateViewQuery, type ViewQueryPatch } from "@/lib/view-query";

const ObjectComparison = dynamic(() =>
	import("@/components/object-comparison").then(
		(module) => module.ObjectComparison,
	),
);

const ObjectCreateDataEditor = dynamic(
	() =>
		import("@/components/object-create-data-editor").then(
			(module) => module.ObjectCreateDataEditor,
		),
	{ loading: () => <p role="status">Loading editor…</p> },
);

function ViewMenu({ children }: { children: ReactNode }) {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const trigger = useRef<HTMLButtonElement>(null);
	useEscapeToCancel({
		enabled: open,
		onCancel: () => {
			setOpen(false);
			trigger.current?.focus();
		},
	});
	useEffect(() => {
		if (!open) return;
		function outside(event: Event) {
			if (
				event.target instanceof Node &&
				!root.current?.contains(event.target) &&
				!document.querySelector('[aria-modal="true"]')
			)
				setOpen(false);
		}
		document.addEventListener("pointerdown", outside);
		document.addEventListener("focusin", outside);
		return () => {
			document.removeEventListener("pointerdown", outside);
			document.removeEventListener("focusin", outside);
		};
	}, [open]);
	return (
		<div ref={root} className="inventory-view">
			<button
				type="button"
				className="ghost"
				aria-expanded={open}
				ref={trigger}
				title="Save view and download"
				onClick={() => setOpen(!open)}
			>
				View ▾
			</button>
			{open ? (
				<div className="card inventory-options stack">{children}</div>
			) : null}
		</div>
	);
}

function IconColumns() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path
				d="M4 5h16v14H4zm2 2v10h3V7zm5 0v10h3V7zm5 0v10h2V7z"
				fill="currentColor"
			/>
		</svg>
	);
}

function IconDataField() {
	return (
		<svg viewBox="0 0 16 16" aria-hidden="true">
			<rect x="2.25" y="3" width="11.5" height="10" rx="2" />
			<path d="M6 3.5v9M10 3.5v9" />
		</svg>
	);
}

function IconSharedComputedField() {
	return (
		<svg viewBox="0 0 16 16" aria-hidden="true">
			<circle cx="5.25" cy="5" r="2" />
			<circle cx="11.25" cy="5.75" r="1.5" />
			<path d="M1.75 13c.3-2.9 1.55-4.5 3.5-4.5s3.2 1.6 3.5 4.5M9.25 9.25c2.65-.65 4.3.7 4.75 3.25" />
		</svg>
	);
}

function IconPersonalComputedField() {
	return (
		<svg viewBox="0 0 16 16" aria-hidden="true">
			<circle cx="8" cy="5" r="2.25" />
			<path d="M3.5 13c.35-3 1.85-4.5 4.5-4.5s4.15 1.5 4.5 4.5" />
		</svg>
	);
}

function IconConnections() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path
				d="M10.6 13.4a1 1 0 0 1 0-1.4l2.8-2.8a3 3 0 1 1 4.2 4.2l-2.1 2.1a3 3 0 0 1-4.2 0 1 1 0 1 1 1.4-1.4 1 1 0 0 0 1.4 0l2.1-2.1a1 1 0 1 0-1.4-1.4L12 13.4a1 1 0 0 1-1.4 0Zm2.8-2.8a1 1 0 0 1 0 1.4l-2.8 2.8a3 3 0 1 1-4.2-4.2l2.1-2.1a3 3 0 0 1 4.2 0 1 1 0 1 1-1.4 1.4 1 1 0 0 0-1.4 0L7.8 12a1 1 0 1 0 1.4 1.4l2.8-2.8a1 1 0 0 1 1.4 0Z"
				fill="currentColor"
			/>
		</svg>
	);
}

const DEFAULT_SELECTED_DATA_COLUMN_COUNT = 3;
const MAX_DATA_PATH_DEPTH = 5;
const MAX_DATA_ARRAY_ITEMS = 3;
const CUSTOM_DATA_FIELD_ID_PREFIX = "custom:";
const EMPTY_OBJECTS: HubuumObjectComputedResponse[] = [];

type DataPathCandidate = {
	id: string;
	path: string[];
	label: string;
	count: number;
	fromSchema: boolean;
};

type CustomDataField = {
	id: string;
	label: string;
	expression: string;
	paths: string[][];
	scope: "user";
};

type ActiveDataColumn = {
	id: string;
	label: string;
	paths: string[][];
	source: "data" | "custom";
};

type DataPreviewEntry = {
	id: string;
	path: string[];
	value: unknown;
};

type DataColumnSortState = {
	columnId: string | null;
	direction: "asc" | "desc";
};

type ComputedColumn = {
	id: string;
	key: string;
	label: string;
	scope: "shared" | "personal";
	resultType: ObjectComputedResultType;
};

type ResolvedObjectGroupingField = ObjectGroupingField & {
	getValue: (objectItem: HubuumObjectComputedResponse) => unknown;
};

type DisplayedAggregateGroup = {
	id: string;
	dimensions: string[];
	count: number;
	aggregate?: ObjectAggregateRow;
	measures?: Array<{
		displayValue: string;
		key: string;
		label: string;
		skippedCount: number;
		value: unknown;
		valueCount: number;
	}>;
	rows?: HubuumObjectComputedResponse[];
};

function toObjectAggregateSort(sort: ObjectGroupSort): ObjectAggregateSort {
	if (sort === "count-asc") return "object_count.asc";
	if (sort === "count-desc") return "object_count.desc";
	if (sort === "value-desc") return "dimensions.desc";
	return "dimensions.asc";
}

async function parseJsonPayload(response: Response): Promise<unknown> {
	const text = await response.text();
	if (!text) {
		return null;
	}

	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

function getDataSearchText(data: unknown): string {
	if (data === null || data === undefined) {
		return "";
	}

	if (typeof data === "string") {
		return data;
	}

	try {
		return JSON.stringify(data);
	} catch {
		return "";
	}
}

function getComputedColumnResult(
	objectItem: HubuumObjectComputedResponse,
	column: ComputedColumn,
): { error: ComputedFieldErrorResponse | null; value: unknown } {
	const computed =
		column.scope === "shared"
			? objectItem.computed.shared
			: objectItem.computed.personal;
	return {
		error: computed?.errors[column.key] ?? null,
		value: computed?.values[column.key],
	};
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getDataPathId(path: string[]): string {
	return JSON.stringify(path);
}

function parseDataPathId(value: string): string[] | null {
	try {
		const parsedValue = JSON.parse(value);
		if (
			Array.isArray(parsedValue) &&
			parsedValue.every((item) => typeof item === "string")
		) {
			return parsedValue;
		}
	} catch {
		// Existing stored preferences used plain top-level keys.
	}

	return value ? [value] : null;
}

function escapeDataPathSegment(segment: string): string {
	return segment.replaceAll("\\", "\\\\").replaceAll(".", "\\.");
}

function formatDataPathLabel(path: string[]): string {
	return path.reduce((label, segment) => {
		if (segment.startsWith("[")) {
			return `${label}${segment}`;
		}
		const escapedSegment = escapeDataPathSegment(segment);
		return label ? `${label}.${escapedSegment}` : escapedSegment;
	}, "");
}

function splitEscapedExpression(value: string, separator: string): string[] {
	const parts: string[] = [];
	let current = "";
	let escaped = false;

	for (const character of value) {
		if (escaped) {
			current += character;
			escaped = false;
			continue;
		}
		if (character === "\\") {
			escaped = true;
			continue;
		}
		if (character === separator) {
			parts.push(current);
			current = "";
			continue;
		}
		current += character;
	}

	if (escaped) {
		current += "\\";
	}
	parts.push(current);
	return parts;
}

function expandArraySegments(segment: string): string[] {
	const parts: string[] = [];
	let remaining = segment;
	const arraySegmentPattern = /^(.*?)(\[(\d+)])$/;

	while (remaining) {
		const match = remaining.match(arraySegmentPattern);
		if (!match) {
			parts.unshift(remaining);
			break;
		}

		parts.unshift(match[2]);
		remaining = match[1];
	}

	return parts.filter(Boolean);
}

function parseDataPathExpression(value: string): string[] | null {
	const segments = splitEscapedExpression(value.trim(), ".")
		.map((segment) => segment.trim())
		.filter(Boolean)
		.flatMap(expandArraySegments);

	return segments.length ? segments : null;
}

function parseCustomDataFieldExpression(value: string): string[][] {
	const seen = new Set<string>();
	const paths: string[][] = [];
	for (const pathExpression of splitEscapedExpression(value, "|")) {
		const path = parseDataPathExpression(pathExpression);
		if (!path) {
			continue;
		}
		const id = getDataPathId(path);
		if (seen.has(id)) {
			continue;
		}
		seen.add(id);
		paths.push(path);
	}
	return paths;
}

function getValueAtDataPath(data: unknown, path: string[]): unknown {
	let current = data;
	for (const segment of path) {
		const arrayIndexMatch = segment.match(/^\[(\d+)\]$/);
		if (arrayIndexMatch) {
			if (!Array.isArray(current)) {
				return undefined;
			}
			current = current[Number.parseInt(arrayIndexMatch[1], 10)];
			continue;
		}

		if (!isPlainObject(current) || !Object.hasOwn(current, segment)) {
			return undefined;
		}
		current = current[segment];
	}
	return current;
}

function isEmptyDataValue(value: unknown): boolean {
	return value === undefined || value === null || value === "";
}

function getValueAtFirstAvailableDataPath(
	data: unknown,
	paths: string[][],
): unknown {
	for (const path of paths) {
		const value = getValueAtDataPath(data, path);
		if (!isEmptyDataValue(value)) {
			return value;
		}
	}
	return undefined;
}

function getComparableDataValue(
	value: unknown,
): string | number | boolean | null {
	if (value === null || value === undefined) {
		return null;
	}

	if (
		typeof value === "string" ||
		typeof value === "number" ||
		typeof value === "boolean"
	) {
		return value;
	}

	return JSON.stringify(value);
}

function compareDataColumnValues(
	left: unknown,
	right: unknown,
	direction: DataColumnSortState["direction"],
): number {
	const leftValue = getComparableDataValue(left);
	const rightValue = getComparableDataValue(right);
	if (leftValue === null && rightValue === null) {
		return 0;
	}
	if (leftValue === null) {
		return 1;
	}
	if (rightValue === null) {
		return -1;
	}

	const directionMultiplier = direction === "asc" ? 1 : -1;
	if (typeof leftValue === "number" && typeof rightValue === "number") {
		return (leftValue - rightValue) * directionMultiplier;
	}

	if (typeof leftValue === "boolean" && typeof rightValue === "boolean") {
		return (Number(leftValue) - Number(rightValue)) * directionMultiplier;
	}

	return (
		String(leftValue).localeCompare(String(rightValue), undefined, {
			numeric: true,
			sensitivity: "base",
		}) * directionMultiplier
	);
}

function getSchemaPropertyPaths(
	jsonSchema: unknown,
	parentPath: string[] = [],
	depth = 1,
): string[][] {
	if (
		!jsonSchema ||
		typeof jsonSchema !== "object" ||
		Array.isArray(jsonSchema)
	) {
		return [];
	}

	const properties = (jsonSchema as { properties?: unknown }).properties;
	if (
		!properties ||
		typeof properties !== "object" ||
		Array.isArray(properties)
	) {
		return [];
	}

	const paths: string[][] = [];
	for (const [key, propertySchema] of Object.entries(
		properties as Record<string, unknown>,
	)) {
		const path = [...parentPath, key];
		const childPaths =
			depth < MAX_DATA_PATH_DEPTH
				? getSchemaPropertyPaths(propertySchema, path, depth + 1)
				: [];
		if (childPaths.length > 0) {
			paths.push(...childPaths);
		} else {
			paths.push(path);
		}
	}

	return paths;
}

function incrementDataPathCount(counts: Map<string, number>, path: string[]) {
	const id = getDataPathId(path);
	counts.set(id, (counts.get(id) ?? 0) + 1);
}

function collectDataPaths(
	value: unknown,
	counts: Map<string, number>,
	parentPath: string[] = [],
	depth = 0,
) {
	if (Array.isArray(value)) {
		if (depth >= MAX_DATA_PATH_DEPTH || value.length === 0) {
			incrementDataPathCount(counts, parentPath);
			return;
		}

		for (const [index, childValue] of value
			.slice(0, MAX_DATA_ARRAY_ITEMS)
			.entries()) {
			const path = [...parentPath, `[${index}]`];
			if (isPlainObject(childValue) || Array.isArray(childValue)) {
				collectDataPaths(childValue, counts, path, depth + 1);
			} else {
				incrementDataPathCount(counts, path);
			}
		}
		return;
	}

	if (!isPlainObject(value)) {
		return;
	}

	for (const [key, childValue] of Object.entries(value)) {
		const path = [...parentPath, key];

		if (
			depth < MAX_DATA_PATH_DEPTH &&
			(isPlainObject(childValue) || Array.isArray(childValue))
		) {
			collectDataPaths(childValue, counts, path, depth + 1);
			continue;
		}

		incrementDataPathCount(counts, path);
	}
}

function isSameOrChildPath(path: string[], maybeParentPath: string[]): boolean {
	if (maybeParentPath.length > path.length) {
		return false;
	}
	return maybeParentPath.every((segment, index) => segment === path[index]);
}

function isOmittedDataPath(path: string[], omittedPaths: string[][]): boolean {
	return omittedPaths.some((omittedPath) =>
		isSameOrChildPath(path, omittedPath),
	);
}

function collectDataPreviewEntries(
	value: unknown,
	omittedPaths: string[][],
	parentPath: string[] = [],
	depth = 0,
): DataPreviewEntry[] {
	if (Array.isArray(value)) {
		if (depth >= MAX_DATA_PATH_DEPTH || value.length === 0) {
			return parentPath.length
				? [{ id: getDataPathId(parentPath), path: parentPath, value }]
				: [];
		}

		return value.slice(0, MAX_DATA_ARRAY_ITEMS).flatMap((childValue, index) => {
			const path = [...parentPath, `[${index}]`];
			if (isOmittedDataPath(path, omittedPaths)) {
				return [];
			}
			if (isPlainObject(childValue) || Array.isArray(childValue)) {
				const childEntries = collectDataPreviewEntries(
					childValue,
					omittedPaths,
					path,
					depth + 1,
				);
				return childEntries.length > 0
					? childEntries
					: [{ id: getDataPathId(path), path, value: childValue }];
			}
			return [{ id: getDataPathId(path), path, value: childValue }];
		});
	}

	if (!isPlainObject(value)) {
		return [];
	}

	const entries: DataPreviewEntry[] = [];
	for (const [key, childValue] of Object.entries(value)) {
		const path = [...parentPath, key];
		if (isOmittedDataPath(path, omittedPaths)) {
			continue;
		}

		if (
			depth < MAX_DATA_PATH_DEPTH &&
			(isPlainObject(childValue) || Array.isArray(childValue))
		) {
			const childEntries = collectDataPreviewEntries(
				childValue,
				omittedPaths,
				path,
				depth + 1,
			);
			if (childEntries.length > 0) {
				entries.push(...childEntries);
			} else {
				entries.push({ id: getDataPathId(path), path, value: childValue });
			}
			continue;
		}

		entries.push({ id: getDataPathId(path), path, value: childValue });
	}

	return entries;
}

function areStringArraysEqual(left: string[], right: string[]): boolean {
	if (left.length !== right.length) {
		return false;
	}
	return left.every((value, index) => value === right[index]);
}

function normalizeCustomDataField(value: unknown): CustomDataField | null {
	if (!value || typeof value !== "object" || Array.isArray(value)) {
		return null;
	}

	const field = value as {
		id?: unknown;
		label?: unknown;
		expression?: unknown;
		scope?: unknown;
	};
	if (
		typeof field.id !== "string" ||
		!field.id.startsWith(CUSTOM_DATA_FIELD_ID_PREFIX) ||
		typeof field.label !== "string" ||
		typeof field.expression !== "string"
	) {
		return null;
	}

	const label = field.label.trim();
	const expression = field.expression.trim();
	const paths = parseCustomDataFieldExpression(expression);
	if (!label || paths.length === 0) {
		return null;
	}

	return {
		id: field.id,
		label,
		expression,
		paths,
		scope: "user",
	};
}

function persistCustomDataFields(
	storageKey: string | null,
	fields: CustomDataField[],
): boolean {
	if (!storageKey || typeof window === "undefined") {
		return false;
	}

	try {
		return writeUserSetting(storageKey, JSON.stringify(fields));
	} catch {
		return false;
	}
}

function formatDataPreviewValue(value: unknown): string {
	if (value === null) {
		return "null";
	}
	if (value === undefined) {
		return "undefined";
	}
	if (typeof value === "string") {
		return value || '""';
	}
	if (typeof value === "number" || typeof value === "boolean") {
		return String(value);
	}
	if (Array.isArray(value)) {
		return `${value.length} item${value.length === 1 ? "" : "s"}`;
	}
	if (typeof value === "object") {
		const keyCount = Object.keys(value as Record<string, unknown>).length;
		return `${keyCount} key${keyCount === 1 ? "" : "s"}`;
	}
	return String(value);
}

function renderObjectDataPreview(
	item: HubuumObjectComputedResponse,
	omittedPaths: string[][] = [],
) {
	const data = item.data;
	if (data === null || data === undefined) {
		return (
			<span className="object-data-chip object-data-chip--empty muted">
				No data
			</span>
		);
	}

	if (typeof data !== "object" || Array.isArray(data)) {
		return (
			<span className="object-data-raw" title={getDataSearchText(data)}>
				{formatDataPreviewValue(data)}
			</span>
		);
	}

	const previewEntries = collectDataPreviewEntries(data, omittedPaths);
	if (previewEntries.length === 0) {
		return (
			<span className="object-data-chip object-data-chip--empty muted">
				No other data
			</span>
		);
	}

	const visibleEntries = previewEntries.slice(0, 10);
	const hiddenCount = previewEntries.length - visibleEntries.length;

	return (
		<div className="object-data-preview">
			{visibleEntries.map((entry) => {
				const formattedLabel = formatDataPathLabel(entry.path);
				const formattedValue = formatDataPreviewValue(entry.value);
				return (
					<span
						key={entry.id}
						className="object-data-chip"
						title={`${formattedLabel}: ${formattedValue}`}
					>
						<span className="object-data-key">{formattedLabel}</span>
						<FieldValue item={item} field={{ ...entry, label: formattedLabel }}>
							<span className="object-data-value">{formattedValue}</span>
						</FieldValue>
					</span>
				);
			})}
			{hiddenCount > 0 ? (
				<span className="object-data-more">+{hiddenCount} more</span>
			) : null}
		</div>
	);
}

function renderPromotedDataValue(value: unknown) {
	if (isEmptyDataValue(value)) {
		return <span className="object-data-column-value muted">-</span>;
	}

	if (isPlainObject(value)) {
		const childEntries = collectDataPreviewEntries(value, []);
		if (childEntries.length === 0) {
			return (
				<span className="object-data-column-value muted">Empty object</span>
			);
		}

		const visibleEntries = childEntries.slice(0, 3);
		const hiddenCount = childEntries.length - visibleEntries.length;
		const previewText = visibleEntries
			.map((entry) => {
				const label = formatDataPathLabel(entry.path);
				return `${label}: ${formatDataPreviewValue(entry.value)}`;
			})
			.join("; ");

		return (
			<span
				className="object-data-column-value"
				title={getDataSearchText(value)}
			>
				{previewText}
				{hiddenCount > 0 ? `; +${hiddenCount} more` : ""}
			</span>
		);
	}

	const formattedValue = formatDataPreviewValue(value);
	return (
		<span className="object-data-column-value" title={getDataSearchText(value)}>
			{formattedValue}
		</span>
	);
}

export function ObjectsExplorer() {
	const router = useRouter();
	const pathname = usePathname();
	const searchParams = useSearchParams();
	const queryClient = useQueryClient();
	const confirm = useConfirm();
	const openFromFind = useRef<((term: string) => void) | null>(null);
	const columnPickerRef = useRef<HTMLDivElement | null>(null);
	const createModalInitializedClassRef = useRef<number | null>(null);
	const selectedClassId = searchParams.get("classId") ?? "";
	const [collectionId, setCollectionId] = useState("");
	const [collectionSelection, setCollectionSelection] =
		useState<Collection | null>(null);
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [dataInput, setDataInput] = useState("{}");
	const [selectedObjectIds, setSelectedObjectIds] = useState<number[]>([]);
	const [isCreateModalOpen, setCreateModalOpen] = useState(false);
	const [isColumnPickerOpen, setColumnPickerOpen] = useState(false);
	const columnMenuRef = useTableMenuPosition(
		columnPickerRef,
		isColumnPickerOpen,
	);
	const [preferredColumns, setSelectedDataColumns] = useState<string[]>([]);
	const [preferredHidden, setHiddenComputedColumnIds] = useState<string[]>([]);
	const [
		loadedHiddenComputedColumnsStorageKey,
		setLoadedHiddenComputedColumnsStorageKey,
	] = useState<string | null>(null);
	const [preferredRaw, setShowRawDataColumn] = useState(true);
	const [loadedRawDataColumnStorageKey, setLoadedRawDataColumnStorageKey] =
		useState<string | null>(null);
	const [customDataFields, setCustomDataFields] = useState<CustomDataField[]>(
		[],
	);
	const [
		loadedCustomDataFieldsStorageKey,
		setLoadedCustomDataFieldsStorageKey,
	] = useState<string | null>(null);
	const [customDataFieldLabel, setCustomDataFieldLabel] = useState("");
	const [customDataFieldExpression, setCustomDataFieldExpression] =
		useState("");
	const [comparison, setComparison] = useState<HubuumObjectComputedResponse[]>(
		[],
	);
	const selectedDataColumns = useMemo(
		() =>
			readStringList(searchParams.get("columns"))?.slice(
				0,
				MAX_SELECTED_DATA_COLUMNS,
			) ?? preferredColumns,
		[searchParams, preferredColumns],
	);
	const hiddenComputedColumnIds = useMemo(
		() => readStringList(searchParams.get("hidden")) ?? preferredHidden,
		[searchParams, preferredHidden],
	);
	const showRawDataColumn = searchParams.has("raw")
		? searchParams.get("raw") === "1"
		: preferredRaw;
	const dataColumnSort = useMemo<DataColumnSortState>(() => {
		const value = searchParams.get("columnSort");
		return {
			columnId: value?.slice(1) || null,
			direction: value?.startsWith("-") ? "desc" : "asc",
		};
	}, [searchParams]);
	function changeColumns(next: string[] | ((current: string[]) => string[])) {
		const columns =
			typeof next === "function" ? next(selectedDataColumns) : next;
		const clearSort =
			dataColumnSort.columnId && !columns.includes(dataColumnSort.columnId);
		if (searchParams.has("columns")) {
			updateViewQuery({
				columns: JSON.stringify(columns),
				...(clearSort ? { columnSort: null } : {}),
			});
		} else {
			setSelectedDataColumns(columns);
			if (clearSort) updateViewQuery({ columnSort: null });
			if (dataColumnStorageKey && isUserSettingsSyncInitialized()) {
				writeUserSetting(dataColumnStorageKey, JSON.stringify(columns));
			}
		}
	}
	function changeHidden(next: string[] | ((current: string[]) => string[])) {
		const hidden =
			typeof next === "function" ? next(hiddenComputedColumnIds) : next;
		if (searchParams.has("hidden"))
			updateViewQuery({ hidden: JSON.stringify(hidden) });
		else setHiddenComputedColumnIds(hidden);
	}
	const { groupFieldIds, groupSort, aggregateLayout, aggregateMeasures } =
		useMemo(() => parseObjectAggregationView(searchParams), [searchParams]);
	const aggregatePagination = useCursorPagination({
		cursorKey: "aggregateCursor",
	});
	const aggregateCursor = aggregatePagination.cursor;
	const parsedClassId = useMemo(() => {
		const value = Number.parseInt(selectedClassId, 10);
		return Number.isFinite(value) && value > 0 ? value : null;
	}, [selectedClassId]);
	const selectedClassQuery = useQuery({
		queryKey: ["classes", "object-explorer", "selected", parsedClassId],
		queryFn: async () => {
			const selectedClasses = await fetchClassesByIds([parsedClassId ?? 0]);
			return selectedClasses[0] ?? null;
		},
		enabled: parsedClassId !== null,
	});
	const collectionDirectory = useDirectorySearch({
		queryKey: ["collection-directory", "object-form"],
		queryFn: fetchCollectionDirectory,
		enabled: isCreateModalOpen,
	});
	const serverFilters = useMemo(
		() =>
			parseObjectServerFilters(
				searchParams.get(OBJECT_SERVER_FILTERS_QUERY_KEY),
			),
		[searchParams],
	);
	const serverFilterSignature = useMemo(
		() => serializeObjectServerFilters(serverFilters),
		[serverFilters],
	);
	useEffect(() => {
		if (
			serverFilters.length &&
			searchParams.get(OBJECT_SERVER_FILTERS_QUERY_KEY) !==
				serverFilterSignature
		) {
			updateViewQuery({
				[OBJECT_SERVER_FILTERS_QUERY_KEY]: serverFilterSignature,
			});
		}
	}, [searchParams, serverFilters, serverFilterSignature]);

	const { showToast } = useToast();

	const pagination = useCursorPagination({
		defaultLimit: 100,
		pageSearch: true,
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: selections belong to the current page.
	useEffect(() => {
		setSelectedObjectIds([]);
	}, [pagination.cursor, pagination.limit]);

	const { sortState, setSort, getSortParam } = useTableSort();
	const clientPaginationQuery = useQuery({
		queryKey: ["client-config", "pagination"],
		queryFn: fetchClientPaginationConfig,
		staleTime: Number.POSITIVE_INFINITY,
		retry: false,
	});
	const pageSizes = objectPageSizes(
		pagination.limit,
		clientPaginationQuery.data?.max_page_limit,
	);
	const effectiveFetchLimit = pageSizes.limit;

	useEffect(() => {
		if (searchParams.get("create") !== "1") {
			return;
		}

		const params = new URLSearchParams(searchParams.toString());
		params.delete("create");
		setCreateModalOpen(true);
		router.replace(
			params.toString() ? `${pathname}?${params.toString()}` : pathname,
		);
	}, [pathname, router, searchParams]);

	const selectedClass = selectedClassQuery.data ?? undefined;
	const createObjectLabel = getObjectCreateLabel(selectedClass?.name);
	const createObjectDialogLabel = getObjectCreationLabel(selectedClass?.name);
	const createObjectNoun = getSingularObjectClassName(selectedClass?.name);
	const dataColumnStorageKey =
		parsedClassId === null
			? null
			: PORTABLE_USER_SETTING_KEYS.objectDataColumns(parsedClassId);
	const hiddenComputedColumnsStorageKey =
		parsedClassId === null
			? null
			: PORTABLE_USER_SETTING_KEYS.objectHiddenComputedColumns(parsedClassId);
	const rawDataColumnStorageKey =
		parsedClassId === null
			? null
			: PORTABLE_USER_SETTING_KEYS.objectRawDataColumn(parsedClassId);
	const customDataFieldsStorageKey =
		parsedClassId === null
			? null
			: PORTABLE_USER_SETTING_KEYS.objectCustomDataFields(parsedClassId);
	const customDataFieldsReady =
		loadedCustomDataFieldsStorageKey === customDataFieldsStorageKey;
	const createSelectedClass = selectedClass;
	const sharedComputedQuery = useQuery({
		queryKey: ["computed-fields", "shared", parsedClassId],
		queryFn: () => fetchSharedComputedFields(parsedClassId ?? 0),
		enabled: parsedClassId !== null,
	});
	const personalComputedQuery = useQuery({
		queryKey: ["computed-fields", "personal", parsedClassId],
		queryFn: () => fetchPersonalComputedFields(parsedClassId ?? 0),
		enabled: parsedClassId !== null,
	});
	const computedColumns = useMemo<ComputedColumn[]>(
		() =>
			resolveObjectServerFilterComputedFields(
				sharedComputedQuery.data?.definitions ?? [],
				personalComputedQuery.data ?? [],
			),
		[personalComputedQuery.data, sharedComputedQuery.data?.definitions],
	);
	const activeComputedColumns = useMemo(
		() =>
			computedColumns.filter(
				(column) => !hiddenComputedColumnIds.includes(column.id),
			),
		[computedColumns, hiddenComputedColumnIds],
	);

	const objectsQuery = useQuery({
		queryKey: [
			"objects",
			parsedClassId,
			pagination.cursor,
			effectiveFetchLimit,
			getSortParam(),
			serverFilterSignature,
		],
		queryFn: async ({ signal }) => {
			// Let an immediate unmount (including Strict Mode replay) cancel
			// this read before it reaches the server.
			await Promise.resolve();
			signal.throwIfAborted();
			return fetchObjectsByClass(
				parsedClassId ?? 0,
				effectiveFetchLimit,
				pagination.cursor,
				getSortParam(),
				serverFilters,
				signal,
			);
		},
		placeholderData: (previous, query) =>
			query?.queryKey[1] === parsedClassId &&
			query?.queryKey[5] === serverFilterSignature
				? previous
				: undefined,
		enabled: parsedClassId !== null,
	});
	const visibleCollectionIds = useMemo(
		() =>
			Array.from(
				new Set(
					[
						selectedClass?.collection.id,
						collectionSelection?.id,
						...(objectsQuery.data?.objects.map(
							(objectItem) => objectItem.collection_id,
						) ?? []),
					].filter((id): id is number => id !== undefined),
				),
			).sort((left, right) => left - right),
		[
			collectionSelection?.id,
			objectsQuery.data?.objects,
			selectedClass?.collection.id,
		],
	);
	const visibleCollectionsQuery = useQuery({
		queryKey: ["collections", "object-explorer", visibleCollectionIds],
		queryFn: async () => fetchCollectionsByIds(visibleCollectionIds),
		enabled: visibleCollectionIds.length > 0,
	});
	const collectionNameById = useMemo(() => {
		const map = new Map<number, string>();
		for (const collection of visibleCollectionsQuery.data ?? []) {
			map.set(collection.id, collection.name);
		}
		if (selectedClass) {
			map.set(selectedClass.collection.id, selectedClass.collection.name);
		}
		if (collectionSelection) {
			map.set(collectionSelection.id, collectionSelection.name);
		}
		return map;
	}, [collectionSelection, selectedClass, visibleCollectionsQuery.data]);
	const activePageCanSeedObjectSamples =
		pagination.cursor === undefined &&
		serverFilters.length === 0 &&
		!objectsQuery.isPlaceholderData;
	const objectSamplesQuery = useQuery({
		queryKey: classObjectSamplesQueryKey(parsedClassId),
		queryFn: () => fetchClassObjectSamples(parsedClassId ?? 0),
		enabled:
			parsedClassId !== null &&
			!activePageCanSeedObjectSamples &&
			objectsQuery.isFetched,
		staleTime: CLASS_OBJECT_SAMPLES_STALE_TIME,
		gcTime: CLASS_OBJECT_SAMPLES_GC_TIME,
	});
	const createMutation = useMutation({
		mutationFn: async (payload: NewHubuumObject) => {
			const response = await fetch(
				`/_hubuum-bff/classes/${payload.hubuum_class_id}/objects`,
				{
					method: "POST",
					headers: {
						"Content-Type": "application/json",
					},
					credentials: "include",
					body: JSON.stringify(payload),
				},
			);
			const responsePayload = await parseJsonPayload(response);

			if (response.status !== 201) {
				throw new Error(
					getApiErrorMessage(responsePayload, "Failed to create object."),
				);
			}

			return payload.hubuum_class_id;
		},
		onSuccess: async (createdClassId) => {
			await queryClient.invalidateQueries({
				queryKey: classObjectSamplesQueryKey(createdClassId),
			});
			await queryClient.invalidateQueries({
				queryKey: ["objects", createdClassId],
			});
			await queryClient.invalidateQueries({
				queryKey: ["object-aggregates", createdClassId],
			});
			setName("");
			setDescription("");
			setDataInput("{}");
			showToast(`${createObjectNoun ?? "Object"} created.`, "success");
			setCreateModalOpen(false);
		},
		onError: (error) => {
			showToast(
				error instanceof Error ? error.message : "Failed to create object.",
				"error",
			);
		},
	});
	const deleteMutation = useMutation({
		mutationFn: async (payload: { classId: number; objectIds: number[] }) => {
			const results = await Promise.all(
				payload.objectIds.map(async (objectId) => {
					const response = await deleteApiV1ClassesByClassIdByObjectId(
						payload.classId,
						objectId,
						{
							credentials: "include",
						},
					);

					if (response.status !== 204) {
						throw new Error(
							`#${objectId}: ${getApiErrorMessage(response.data, "Failed to delete object.")}`,
						);
					}
				}),
			);
			return { classId: payload.classId, count: results.length };
		},
		onSuccess: async ({ classId: deletedClassId, count }) => {
			await queryClient.invalidateQueries({
				queryKey: classObjectSamplesQueryKey(deletedClassId),
			});
			await queryClient.invalidateQueries({
				queryKey: ["objects", deletedClassId],
			});
			await queryClient.invalidateQueries({
				queryKey: ["object-aggregates", deletedClassId],
			});
			setSelectedObjectIds([]);
			showToast(`${count} object${count === 1 ? "" : "s"} deleted.`, "success");
		},
		onError: (error) => {
			showToast(
				error instanceof Error
					? error.message
					: "Failed to delete selected objects.",
				"error",
			);
		},
	});

	const deleteSelectedObjects = useCallback(async () => {
		if (
			objectsQuery.isPlaceholderData ||
			!selectedObjectIds.length ||
			parsedClassId === null
		) {
			return;
		}

		const confirmed = await confirm({
			title: `Delete ${selectedObjectIds.length} selected object${
				selectedObjectIds.length === 1 ? "" : "s"
			}?`,
			description: "This removes the selected objects and cannot be undone.",
			confirmLabel: "Delete",
			tone: "danger",
		});
		if (!confirmed) {
			return;
		}

		deleteMutation.mutate({
			classId: parsedClassId,
			objectIds: [...selectedObjectIds],
		});
	}, [
		objectsQuery.isPlaceholderData,
		confirm,
		selectedObjectIds,
		parsedClassId,
		deleteMutation,
	]);

	useEffect(() => {
		if (!isCreateModalOpen) {
			createModalInitializedClassRef.current = null;
			return;
		}
		if (
			!createSelectedClass ||
			createModalInitializedClassRef.current === createSelectedClass.id
		) {
			return;
		}
		createModalInitializedClassRef.current = createSelectedClass.id;
		setCollectionId(String(createSelectedClass.collection.id));
		setCollectionSelection(createSelectedClass.collection);
		collectionDirectory.setSearch(String(createSelectedClass.collection.id));
		const initialData = buildObjectCreateDataModel(
			createSelectedClass.json_schema,
			[],
		).initialData;
		setDataInput(JSON.stringify(initialData, null, 2));
	}, [collectionDirectory.setSearch, createSelectedClass, isCreateModalOpen]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: selected object ids must reset when the server result scope changes.
	useEffect(() => {
		setSelectedObjectIds((current) => (current.length ? [] : current));
	}, [selectedClassId, serverFilterSignature]);

	const pageData = objectsQuery.data;
	const objects = pageData?.objects ?? EMPTY_OBJECTS;
	useEffect(() => {
		if (
			parsedClassId === null ||
			!activePageCanSeedObjectSamples ||
			!objectsQuery.isSuccess
		) {
			return;
		}
		queryClient.setQueryData(
			classObjectSamplesQueryKey(parsedClassId),
			objects.slice(0, 100),
		);
	}, [
		activePageCanSeedObjectSamples,
		objects,
		objectsQuery.isSuccess,
		parsedClassId,
		queryClient,
	]);
	const serverFilterSampleData = useMemo(() => {
		const dataByObjectId = new Map<number, unknown>();
		for (const objectItem of objectSamplesQuery.data ?? []) {
			dataByObjectId.set(objectItem.id, objectItem.data);
		}
		for (const objectItem of objects) {
			dataByObjectId.set(objectItem.id, objectItem.data);
		}
		return [...dataByObjectId.values()];
	}, [objectSamplesQuery.data, objects]);
	const savedColumns = searchParams.get("columns");
	const dataColumnCandidates = useMemo<DataPathCandidate[]>(() => {
		const schemaPaths = getSchemaPropertyPaths(selectedClass?.json_schema);
		const counts = new Map<string, number>();
		for (const objectItem of objects) {
			collectDataPaths(objectItem.data, counts);
		}

		const schemaIds = schemaPaths.map(getDataPathId);
		const schemaIdSet = new Set(schemaIds);
		const inferredKeys = [...counts.keys()]
			.filter((key) => !schemaIdSet.has(key))
			.sort((left, right) => {
				const countDelta = (counts.get(right) ?? 0) - (counts.get(left) ?? 0);
				return countDelta || left.localeCompare(right);
			});

		// A saved field can be absent on this page. Keep the column visible and removable.
		const saved =
			readStringList(savedColumns)
				?.slice(0, MAX_SELECTED_DATA_COLUMNS)
				.filter((id) => !id.startsWith(CUSTOM_DATA_FIELD_ID_PREFIX)) ?? [];
		return [...new Set([...schemaIds, ...inferredKeys, ...saved])]
			.map((id) => {
				const path = parseDataPathId(id);
				if (!path) {
					return null;
				}
				return {
					id,
					path,
					label: formatDataPathLabel(path),
					count: counts.get(id) ?? 0,
					fromSchema: schemaIdSet.has(id),
				};
			})
			.filter((candidate): candidate is DataPathCandidate =>
				Boolean(candidate),
			);
	}, [objects, selectedClass?.json_schema, savedColumns]);
	const activeDataColumns = useMemo<ActiveDataColumn[]>(() => {
		const candidatesById = new Map(
			dataColumnCandidates.map((column) => [column.id, column]),
		);
		const customFieldsById = new Map(
			customDataFields.map((field) => [field.id, field]),
		);
		return selectedDataColumns
			.map((columnId) => {
				const candidate = candidatesById.get(columnId);
				if (candidate) {
					return {
						id: candidate.id,
						label: candidate.label,
						paths: [candidate.path],
						source: "data" as const,
					};
				}

				const customField = customFieldsById.get(columnId);
				if (customField) {
					return {
						id: customField.id,
						label: customField.label,
						paths: customField.paths,
						source: "custom" as const,
					};
				}

				return null;
			})
			.filter((column): column is ActiveDataColumn => column !== null);
	}, [customDataFields, dataColumnCandidates, selectedDataColumns]);
	const dataColumnHeadings = useMemo(
		() => getDataColumnHeadings(activeDataColumns),
		[activeDataColumns],
	);
	const sortedDataColumnCandidates = useMemo(
		() =>
			[...dataColumnCandidates].sort((left, right) =>
				left.label.localeCompare(right.label),
			),
		[dataColumnCandidates],
	);
	const serverFilterDataFields = useMemo(
		() =>
			resolveObjectServerFilterDataFields(
				selectedClass?.json_schema,
				serverFilterSampleData,
			),
		[selectedClass?.json_schema, serverFilterSampleData],
	);
	const serverFilterComputedFields = computedColumns;
	const aggregateMeasureFields = useMemo<ObjectAggregateMeasureField[]>(
		() => [
			...serverFilterDataFields
				.filter((field) => field.dataType === "number")
				.map((field) => ({
					field: `json_data.${field.path.join(",")}`,
					id: `data:${field.id}`,
					label: field.label,
					section: "Data fields" as const,
				})),
			...computedColumns
				.filter(
					(field) =>
						field.resultType === "number" || field.resultType === "integer",
				)
				.map((field) => ({
					field: `computed.${field.scope}.${field.key}`,
					id: `computed:${field.id}`,
					label: `${field.scope === "shared" ? "Shared" : "Personal"} · ${field.label}`,
					section: "Computed fields" as const,
				})),
		],
		[computedColumns, serverFilterDataFields],
	);
	const groupingFields = useMemo<ResolvedObjectGroupingField[]>(() => {
		const fields: ResolvedObjectGroupingField[] = [
			{
				id: "object:collection",
				label: "Collection",
				section: "Object fields",
				serverGroupBy: "collection_id",
				getValue: (objectItem) => {
					const collectionName = collectionNameById.get(
						objectItem.collection_id,
					);
					return collectionName
						? `${collectionName} (#${objectItem.collection_id})`
						: `#${objectItem.collection_id}`;
				},
			},
			{
				id: "object:name",
				label: "Name",
				section: "Object fields",
				serverGroupBy: "name",
				getValue: (objectItem) => objectItem.name,
			},
			{
				id: "object:description",
				label: "Description",
				section: "Object fields",
				serverGroupBy: "description",
				getValue: (objectItem) => objectItem.description,
			},
			{
				id: "object:created-at",
				label: "Created at",
				section: "Object fields",
				serverGroupBy: "created_at",
				getValue: (objectItem) => objectItem.created_at,
			},
			{
				id: "object:updated-at",
				label: "Updated at",
				section: "Object fields",
				serverGroupBy: "updated_at",
				getValue: (objectItem) => objectItem.updated_at,
			},
		];

		for (const column of sortedDataColumnCandidates) {
			const serverPath = toServerFilterDataPath(column.path);
			fields.push({
				id: `data:${column.id}`,
				label: column.label,
				section: "Data fields",
				serverGroupBy: serverPath
					? `json_data.${serverPath.join(",")}`
					: undefined,
				getValue: (objectItem) =>
					getValueAtDataPath(objectItem.data, column.path),
			});
		}
		for (const groupFieldId of groupFieldIds) {
			if (
				groupFieldId.startsWith("data:") &&
				!fields.some((field) => field.id === groupFieldId)
			) {
				const path = parseDataPathId(groupFieldId.slice("data:".length));
				if (path) {
					fields.push({
						id: groupFieldId,
						label: formatDataPathLabel(path),
						section: "Data fields",
						serverGroupBy: toServerFilterDataPath(path)
							? `json_data.${toServerFilterDataPath(path)?.join(",")}`
							: undefined,
						getValue: (objectItem) => getValueAtDataPath(objectItem.data, path),
					});
				}
			}
		}
		for (const field of [...customDataFields].sort((left, right) =>
			left.label.localeCompare(right.label),
		)) {
			fields.push({
				id: `custom:${field.id}`,
				label: field.label,
				section: "Custom fields",
				getValue: (objectItem) =>
					getValueAtFirstAvailableDataPath(objectItem.data, field.paths),
			});
		}
		for (const column of [...computedColumns].sort((left, right) =>
			left.label.localeCompare(right.label),
		)) {
			fields.push({
				id: `computed:${column.id}`,
				label: `${column.scope === "shared" ? "Shared" : "Personal"} · ${column.label}`,
				section: "Computed fields",
				serverGroupBy: `computed.${column.scope}.${column.key}`,
				getValue: (objectItem) =>
					getComputedColumnResult(objectItem, column).value,
			});
		}

		return fields;
	}, [
		collectionNameById,
		computedColumns,
		customDataFields,
		groupFieldIds,
		sortedDataColumnCandidates,
	]);
	const columnMenuWidth = useMemo(() => {
		const standardLength = dataColumnCandidates.reduce(
			(maxLength, column) => Math.max(maxLength, column.label.length),
			0,
		);
		const customLength = customDataFields.reduce(
			(maxLength, field) =>
				Math.max(maxLength, field.label.length, field.expression.length),
			0,
		);
		const widthCh = Math.max(
			34,
			Math.min(96, Math.max(standardLength, customLength) + 14),
		);
		return `${Math.round(widthCh * 8.5)}px`;
	}, [customDataFields, dataColumnCandidates]);
	const searchTerm = normalizeSearchTerm(searchParams.get("search"));
	const filteredObjects = useMemo(
		() =>
			!searchTerm
				? objects
				: objects.filter((objectItem) =>
						matchesFreeTextSearch(
							searchTerm,
							objectItem.name,
							objectItem.description,
							getDataSearchText(objectItem.data),
							getDataSearchText(objectItem.computed.shared.values),
							getDataSearchText(objectItem.computed.personal?.values),
						),
					),
		[objects, searchTerm],
	);
	const activeGroupingFields = useMemo(
		() =>
			groupFieldIds.flatMap((id) =>
				groupingFields.filter((field) => field.id === id),
			),
		[groupFieldIds, groupingFields],
	);
	const activeGroupingField = activeGroupingFields[0] ?? null;
	const serverGroupBy = activeGroupingFields.flatMap((field) =>
		field.serverGroupBy ? [field.serverGroupBy] : [],
	);
	const groupingSignature = JSON.stringify(serverGroupBy);
	const groupingLabel = activeGroupingFields
		.map((field) => field.label)
		.join(" → ");
	const groupColumns = useMemo(
		() =>
			activeGroupingFields.length > 0
				? activeGroupingFields.map(({ id, label }) => ({ id, label }))
				: [{ id: "scope", label: "Scope" }],
		[activeGroupingFields],
	);
	const serverAggregationActive =
		serverGroupBy.length > 0 || aggregateMeasures.length > 0;
	const treeAggregationActive =
		parsedClassId !== null &&
		serverGroupBy.length > 1 &&
		aggregateLayout === "tree";
	const aggregateMeasureSignature = aggregateMeasures
		.map((measure) => `${measure.operation}:${measure.field}`)
		.join("|");
	const aggregateMeasureFieldLabels = useMemo(
		() =>
			new Map(
				aggregateMeasureFields.map((field) => [field.field, field.label]),
			),
		[aggregateMeasureFields],
	);
	const naturalAggregateSort =
		groupSort === "value-asc" || groupSort === "value-desc";
	const objectAggregatesQuery = useQuery({
		queryKey: [
			"object-aggregates",
			parsedClassId,
			groupingSignature,
			aggregateMeasureSignature,
			groupSort,
			effectiveFetchLimit,
			naturalAggregateSort ? null : aggregateCursor,
			serverFilterSignature,
		],
		queryFn: async ({ signal }) => {
			const request = {
				classId: parsedClassId ?? 0,
				groupBy: serverGroupBy,
				measures: aggregateMeasures,
				sort: toObjectAggregateSort(groupSort),
				limit: effectiveFetchLimit,
				filters: serverFilters,
			};
			if (!naturalAggregateSort) {
				return fetchObjectAggregates(
					{ ...request, cursor: aggregateCursor ?? undefined },
					signal,
				);
			}
			const rows = await fetchAllObjectAggregates(request, signal);
			return {
				rows,
				nextCursor: null,
				prevCursor: null,
				totalCount: rows.length,
				pageLimit: effectiveFetchLimit,
			};
		},
		select: (data) => {
			if (!naturalAggregateSort) return data;
			// Natural order spans server pages; paginate the complete cached result.
			const offset = Number(aggregateCursor) || 0;
			const end = offset + effectiveFetchLimit;
			return {
				...data,
				rows: data.rows.slice(offset, end),
				nextCursor: end < data.rows.length ? String(end) : null,
				prevCursor:
					offset > 0 ? String(Math.max(0, offset - effectiveFetchLimit)) : null,
			};
		},
		placeholderData: (previous, query) =>
			query?.queryKey[1] === parsedClassId &&
			query.queryKey[2] === groupingSignature &&
			query.queryKey[3] === aggregateMeasureSignature &&
			query.queryKey[4] === groupSort &&
			query.queryKey[5] === effectiveFetchLimit &&
			query.queryKey[7] === serverFilterSignature
				? previous
				: undefined,
		enabled:
			parsedClassId !== null &&
			serverAggregationActive &&
			!treeAggregationActive,
	});
	const serverAggregateGroups = useMemo<DisplayedAggregateGroup[]>(
		() =>
			(objectAggregatesQuery.data?.rows ?? []).map((row) => {
				const dimensions =
					row.dimensions.length > 0
						? row.dimensions.map((dimension) =>
								formatObjectAggregateDimension(dimension, collectionNameById),
							)
						: ["All matching objects"];
				return {
					id: JSON.stringify(row.dimensions),
					aggregate: row,
					dimensions,
					count: row.object_count,
					measures: (row.measures ?? []).map((measure, index) => ({
						displayValue: formatObjectAggregateMeasure(measure),
						key: `${measure.operation}:${measure.field}:${index}`,
						label: formatObjectAggregateMeasureLabel(
							measure.operation,
							aggregateMeasureFieldLabels.get(measure.field) ?? measure.field,
						),
						skippedCount: measure.skipped_count,
						value: measure.state === "empty" ? null : measure.value,
						valueCount: measure.value_count,
					})),
				};
			}),
		[
			aggregateMeasureFieldLabels,
			collectionNameById,
			objectAggregatesQuery.data?.rows,
		],
	);
	const groupedObjects = useMemo(
		() =>
			activeGroupingField && !serverAggregationActive
				? groupObjectRows(
						filteredObjects,
						activeGroupingField.getValue,
						groupSort,
					).map((group) => ({ ...group, dimensions: [group.label] }))
				: [],
		[activeGroupingField, filteredObjects, groupSort, serverAggregationActive],
	);
	const displayedGroups: readonly DisplayedAggregateGroup[] =
		serverAggregationActive ? serverAggregateGroups : groupedObjects;
	const hasAggregateView =
		activeGroupingField !== null || aggregateMeasures.length > 0;
	const displayedObjects = useMemo(() => {
		if (!dataColumnSort.columnId) {
			return filteredObjects;
		}

		const sortedColumn = activeDataColumns.find(
			(column) => column.id === dataColumnSort.columnId,
		);
		if (!sortedColumn) {
			return filteredObjects;
		}

		return [...filteredObjects].sort((left, right) => {
			const result = compareDataColumnValues(
				getValueAtFirstAvailableDataPath(left.data, sortedColumn.paths),
				getValueAtFirstAvailableDataPath(right.data, sortedColumn.paths),
				dataColumnSort.direction,
			);
			if (result !== 0) {
				return result;
			}
			return left.id - right.id;
		});
	}, [activeDataColumns, dataColumnSort, filteredObjects]);
	const groupedExportView = useMemo<
		TableExportView<DisplayedAggregateGroup>
	>(() => {
		const columns: TableExportColumn<DisplayedAggregateGroup>[] = [
			...groupColumns.map((column, index) => ({
				key: column.id,
				label: column.label,
				getValue: (group: DisplayedAggregateGroup) =>
					group.dimensions[index] ?? "—",
			})),
			{
				key: "count",
				label: "Count",
				getValue: (group) => group.count,
			},
		];
		for (const [index, measure] of aggregateMeasures.entries()) {
			const fieldLabel =
				aggregateMeasureFieldLabels.get(measure.field) ?? measure.field;
			columns.push({
				key: `measure.${index}.${measure.operation}.${measure.field}`,
				label: formatObjectAggregateMeasureLabel(measure.operation, fieldLabel),
				getValue: (group) => group.measures?.[index]?.value ?? null,
			});
			columns.push({
				key: `measure.${index}.value_count`,
				label: `${fieldLabel} · contributing values`,
				getValue: (group) => group.measures?.[index]?.valueCount ?? 0,
			});
			columns.push({
				key: `measure.${index}.skipped_count`,
				label: `${fieldLabel} · skipped values`,
				getValue: (group) => group.measures?.[index]?.skippedCount ?? 0,
			});
		}

		return {
			id:
				parsedClassId === null
					? "objects.grouped"
					: `objects.class.${parsedClassId}.grouped`,
			fileName: `${selectedClass?.name ?? "objects"}-aggregates-view`,
			sheetName: `${selectedClass?.name ?? "Objects"} aggregates`,
			columns,
			rows: displayedGroups,
		};
	}, [
		groupColumns,
		aggregateMeasureFieldLabels,
		aggregateMeasures,
		displayedGroups,
		parsedClassId,
		selectedClass?.name,
	]);
	const objectExportColumns = useMemo<
		TableExportColumn<HubuumObjectComputedResponse>[]
	>(() => {
		const columns: TableExportColumn<HubuumObjectComputedResponse>[] = [
			{ key: "id", label: "ID", getValue: (item) => item.id },
			{ key: "name", label: "Name", getValue: (item) => item.name },
			{
				key: "collection",
				label: "Collection",
				getValue: (item) => {
					const collectionName = collectionNameById.get(item.collection_id);
					return collectionName
						? `${collectionName} (#${item.collection_id})`
						: item.collection_id;
				},
			},
			{
				key: "description",
				label: "Description",
				getValue: (item) => item.description,
			},
		];
		for (const column of activeDataColumns) {
			const heading = dataColumnHeadings.get(column.id) ?? {
				context: "",
				label: column.label,
			};
			columns.push({
				key: `data.${column.id}`,
				label: heading.context
					? `${heading.context} · ${heading.label}`
					: heading.label,
				getValue: (item) =>
					getValueAtFirstAvailableDataPath(item.data, column.paths),
			});
		}
		for (const column of activeComputedColumns) {
			columns.push({
				key: `computed.${column.id}`,
				label: `${column.scope === "shared" ? "S" : "P"}: ${column.label}`,
				getValue: (item) => getComputedColumnResult(item, column).value,
			});
		}
		if (showRawDataColumn) {
			columns.push({
				key: "data",
				label: "Data",
				getValue: (item) => item.data,
			});
		}
		return columns;
	}, [
		activeComputedColumns,
		activeDataColumns,
		collectionNameById,
		dataColumnHeadings,
		showRawDataColumn,
	]);
	const objectExportView = useMemo<
		TableExportView<HubuumObjectComputedResponse>
	>(
		() => ({
			id: parsedClassId === null ? "objects" : `objects.class.${parsedClassId}`,
			fileName: `${selectedClass?.name ?? "objects"}-view`,
			sheetName: selectedClass?.name ?? "Objects",
			columns: objectExportColumns,
			rows: displayedObjects,
		}),
		[displayedObjects, objectExportColumns, parsedClassId, selectedClass?.name],
	);
	useResizableTable({
		tableId: "objects-table",
		storageKey: "objects",
		columnSignature: [
			objectsQuery.data ? "ready" : "pending",
			filteredObjects.length > 0 ? "visible" : "hidden",
			hasAggregateView
				? `aggregate:${JSON.stringify(groupFieldIds)}:${aggregateMeasureSignature}`
				: "ungrouped",
			...activeDataColumns.map((column) => column.id),
			...activeComputedColumns.map((column) => column.id),
			showRawDataColumn ? "raw" : "no-raw",
		].join("|"),
	});
	const allSelected =
		!hasAggregateView &&
		displayedObjects.length > 0 &&
		selectedObjectIds.length === displayedObjects.length;
	const activeStandardDataColumnCount = activeDataColumns.filter(
		(column) => column.source === "data",
	).length;
	const activeCustomDataColumnCount = activeDataColumns.filter(
		(column) => column.source === "custom",
	).length;

	useEffect(() => {
		if (!hasAggregateView) return;
		setSelectedObjectIds((current) => (current.length ? [] : current));
	}, [hasAggregateView]);

	useEffect(() => {
		setLoadedHiddenComputedColumnsStorageKey(null);
		if (!hiddenComputedColumnsStorageKey) {
			setHiddenComputedColumnIds((current) => (current.length ? [] : current));
			return;
		}
		if (sharedComputedQuery.isLoading || personalComputedQuery.isLoading) {
			return;
		}

		const availableIds = new Set(computedColumns.map((column) => column.id));
		try {
			const storedValue = window.localStorage.getItem(
				hiddenComputedColumnsStorageKey,
			);
			if (storedValue !== null) {
				const parsedValue = JSON.parse(storedValue);
				if (Array.isArray(parsedValue)) {
					const nextHiddenIds = parsedValue
						.filter((value): value is string => typeof value === "string")
						.filter((value, index, values) => values.indexOf(value) === index)
						.filter((value) => availableIds.has(value));
					setHiddenComputedColumnIds((current) =>
						areStringArraysEqual(current, nextHiddenIds)
							? current
							: nextHiddenIds,
					);
					setLoadedHiddenComputedColumnsStorageKey(
						hiddenComputedColumnsStorageKey,
					);
					return;
				}
			}
		} catch {
			// Ignore unavailable or malformed localStorage.
		}

		setHiddenComputedColumnIds((current) => (current.length ? [] : current));
		setLoadedHiddenComputedColumnsStorageKey(hiddenComputedColumnsStorageKey);
	}, [
		computedColumns,
		hiddenComputedColumnsStorageKey,
		personalComputedQuery.isLoading,
		sharedComputedQuery.isLoading,
	]);

	useEffect(() => {
		if (
			searchParams.has("hidden") ||
			!hiddenComputedColumnsStorageKey ||
			loadedHiddenComputedColumnsStorageKey !==
				hiddenComputedColumnsStorageKey ||
			!isUserSettingsSyncInitialized()
		) {
			return;
		}

		try {
			writeUserSetting(
				hiddenComputedColumnsStorageKey,
				JSON.stringify(hiddenComputedColumnIds),
			);
		} catch {
			// Ignore unavailable localStorage.
		}
	}, [
		searchParams,
		hiddenComputedColumnIds,
		hiddenComputedColumnsStorageKey,
		loadedHiddenComputedColumnsStorageKey,
	]);

	useEffect(() => {
		setLoadedCustomDataFieldsStorageKey(null);
		if (!customDataFieldsStorageKey) {
			setCustomDataFields((current) => (current.length ? [] : current));
			setLoadedCustomDataFieldsStorageKey(null);
			return;
		}

		try {
			const storedValue = window.localStorage.getItem(
				customDataFieldsStorageKey,
			);
			if (storedValue) {
				const parsedValue = JSON.parse(storedValue);
				if (Array.isArray(parsedValue)) {
					const nextFields = parsedValue
						.map(normalizeCustomDataField)
						.filter((field): field is CustomDataField => field !== null);
					setCustomDataFields((current) =>
						JSON.stringify(current) === JSON.stringify(nextFields)
							? current
							: nextFields,
					);
					setLoadedCustomDataFieldsStorageKey(customDataFieldsStorageKey);
					return;
				}
			}
		} catch {
			// Ignore unavailable or malformed localStorage.
		}

		setCustomDataFields((current) => (current.length ? [] : current));
		setLoadedCustomDataFieldsStorageKey(customDataFieldsStorageKey);
	}, [customDataFieldsStorageKey]);

	useEffect(() => {
		if (
			!customDataFieldsStorageKey ||
			!customDataFieldsReady ||
			!isUserSettingsSyncInitialized()
		) {
			return;
		}

		try {
			writeUserSetting(
				customDataFieldsStorageKey,
				JSON.stringify(customDataFields),
			);
		} catch {
			// Ignore unavailable localStorage.
		}
	}, [customDataFields, customDataFieldsStorageKey, customDataFieldsReady]);

	useEffect(() => {
		if (!customDataFieldsReady) {
			return;
		}
		if (!dataColumnStorageKey) {
			setSelectedDataColumns((current) => (current.length ? [] : current));
			return;
		}
		if (dataColumnCandidates.length === 0 && customDataFields.length === 0) {
			setSelectedDataColumns((current) => (current.length ? [] : current));
			return;
		}

		try {
			const storedValue = window.localStorage.getItem(dataColumnStorageKey);
			if (storedValue) {
				const parsedValue = JSON.parse(storedValue);
				if (Array.isArray(parsedValue)) {
					if (parsedValue.length === 0) {
						setSelectedDataColumns((current) =>
							current.length ? [] : current,
						);
						return;
					}

					const candidateIds = new Set([
						...dataColumnCandidates.map((column) => column.id),
						...customDataFields.map((field) => field.id),
					]);
					const nextColumns = parsedValue
						.filter((value): value is string => typeof value === "string")
						.map((value) => {
							if (value.startsWith(CUSTOM_DATA_FIELD_ID_PREFIX)) {
								return value;
							}
							const path = parseDataPathId(value);
							return path ? getDataPathId(path) : null;
						})
						.filter((id): id is string => id !== null)
						.filter((id) => candidateIds.has(id))
						.slice(0, MAX_SELECTED_DATA_COLUMNS);
					if (nextColumns.length > 0) {
						setSelectedDataColumns((current) =>
							areStringArraysEqual(current, nextColumns)
								? current
								: nextColumns,
						);
						return;
					}
				}
			}
		} catch {
			// Ignore unavailable or malformed localStorage.
		}

		const nextColumns = dataColumnCandidates
			.slice(0, DEFAULT_SELECTED_DATA_COLUMN_COUNT)
			.map((column) => column.id);
		setSelectedDataColumns((current) =>
			areStringArraysEqual(current, nextColumns) ? current : nextColumns,
		);
	}, [
		customDataFields,
		customDataFieldsReady,
		dataColumnCandidates,
		dataColumnStorageKey,
	]);

	useEffect(() => {
		setLoadedRawDataColumnStorageKey(null);
		if (!rawDataColumnStorageKey || !isUserSettingsSyncInitialized()) {
			setShowRawDataColumn((current) => (current ? current : true));
			return;
		}

		try {
			const storedValue = window.localStorage.getItem(rawDataColumnStorageKey);
			if (storedValue === "hidden") {
				setShowRawDataColumn(false);
				setLoadedRawDataColumnStorageKey(rawDataColumnStorageKey);
				return;
			}
			if (storedValue === "visible") {
				setShowRawDataColumn(true);
				setLoadedRawDataColumnStorageKey(rawDataColumnStorageKey);
				return;
			}
		} catch {
			// Ignore unavailable localStorage.
		}

		setShowRawDataColumn((current) => (current ? current : true));
		setLoadedRawDataColumnStorageKey(rawDataColumnStorageKey);
	}, [rawDataColumnStorageKey]);

	useEffect(() => {
		if (
			searchParams.has("raw") ||
			!rawDataColumnStorageKey ||
			loadedRawDataColumnStorageKey !== rawDataColumnStorageKey ||
			!isUserSettingsSyncInitialized()
		) {
			return;
		}

		try {
			writeUserSetting(
				rawDataColumnStorageKey,
				showRawDataColumn ? "visible" : "hidden",
			);
		} catch {
			// Ignore unavailable localStorage.
		}
	}, [
		searchParams,
		loadedRawDataColumnStorageKey,
		rawDataColumnStorageKey,
		showRawDataColumn,
	]);

	useEffect(() => {
		if (!isColumnPickerOpen) {
			return;
		}

		function onPointerDown(event: MouseEvent) {
			if (!columnPickerRef.current?.contains(event.target as Node)) {
				setColumnPickerOpen(false);
			}
		}

		document.addEventListener("mousedown", onPointerDown);
		return () => {
			document.removeEventListener("mousedown", onPointerDown);
		};
	}, [isColumnPickerOpen]);
	useEscapeToCancel({
		enabled: isColumnPickerOpen,
		onCancel: () => {
			setColumnPickerOpen(false);
			window.setTimeout(
				() =>
					columnPickerRef.current
						?.querySelector<HTMLButtonElement>(".object-column-picker-trigger")
						?.focus(),
				0,
			);
		},
	});

	const shiftSelect = useShiftSelect({
		items: displayedObjects,
		selectedIds: selectedObjectIds,
		setSelectedIds: setSelectedObjectIds,
		getId: (objectItem) => objectItem.id,
	});
	const { peek } = useInvestigation();
	const tableContext = { rows: displayedObjects, columns: selectedDataColumns };
	const previewRows = displayedObjects.map((item) => ({
		table: tableContext,
		resource: objectResource(item),
		name: item.name,
	}));
	const workspace = useInventoryWorkspace(
		previewRows,
		objectsQuery.isPlaceholderData,
	);
	const selected = displayedObjects.filter((item) =>
		selectedObjectIds.includes(item.id),
	);
	const viewParams = new URLSearchParams(searchParams);
	viewParams.set("layout", workspace.layout);
	viewParams.set("columns", JSON.stringify(selectedDataColumns));
	viewParams.set("hidden", JSON.stringify(hiddenComputedColumnIds));
	viewParams.set("raw", showRawDataColumn ? "1" : "0");
	const keyboardNav = useTableKeyboardNav({
		onPreview: (item) =>
			peek({ resource: objectResource(item), name: item.name }, previewRows),
		items: displayedObjects,
		enabled: !objectsQuery.isPlaceholderData,
		getId: (objectItem) => objectItem.id,
		onOpen: (objectItem) =>
			router.push(`/objects/${objectItem.hubuum_class_id}/${objectItem.id}`),
	});

	useEffect(() => {
		if (!selectedObjectIds.length) {
			return;
		}

		const existingIds = new Set(
			displayedObjects.map((objectItem) => objectItem.id),
		);
		setSelectedObjectIds((current) => {
			const next = current.filter((objectId) => existingIds.has(objectId));
			return next.length === current.length ? current : next;
		});
	}, [displayedObjects, selectedObjectIds]);

	useEffect(() => {
		const onOpenCreate = (event: Event) => {
			const customEvent = event as CustomEvent<OpenCreateEventDetail>;
			if (customEvent.detail?.section !== "objects") {
				return;
			}
			setCreateModalOpen(true);
		};

		window.addEventListener(OPEN_CREATE_EVENT, onOpenCreate);
		return () => window.removeEventListener(OPEN_CREATE_EVENT, onOpenCreate);
	}, []);

	useEffect(() => {
		const onDeselectAll = () => {
			setSelectedObjectIds([]);
		};

		const onSelectAll = () => {
			if (objectsQuery.isPlaceholderData) return;
			setSelectedObjectIds(displayedObjects.map((obj) => obj.id));
		};

		window.addEventListener(DESELECT_ALL_EVENT, onDeselectAll);
		window.addEventListener(SELECT_ALL_EVENT, onSelectAll);
		return () => {
			window.removeEventListener(DESELECT_ALL_EVENT, onDeselectAll);
			window.removeEventListener(SELECT_ALL_EVENT, onSelectAll);
		};
	}, [displayedObjects, objectsQuery.isPlaceholderData]);

	useEffect(() => {
		window.dispatchEvent(
			new CustomEvent(SELECTION_STATE_EVENT, {
				detail: {
					count: selectedObjectIds.length,
					deleteHandler:
						selectedObjectIds.length > 0 && parsedClassId !== null
							? deleteSelectedObjects
							: null,
				},
			}),
		);
	}, [selectedObjectIds.length, parsedClassId, deleteSelectedObjects]);

	function renderSortIndicator(column: string) {
		if (dataColumnSort.columnId) {
			return (
				<span className="sort-indicator" aria-hidden="true">
					⇅
				</span>
			);
		}
		if (sortState.column !== column) {
			return (
				<span className="sort-indicator" aria-hidden="true">
					⇅
				</span>
			);
		}

		return (
			<span
				className="sort-indicator sort-indicator--active"
				aria-hidden="true"
			>
				{sortState.direction === "asc" ? "↑" : "↓"}
			</span>
		);
	}

	function renderDataSortIndicator(columnId: string) {
		if (dataColumnSort.columnId !== columnId) {
			return (
				<span className="sort-indicator" aria-hidden="true">
					⇅
				</span>
			);
		}

		return (
			<span
				className="sort-indicator sort-indicator--active"
				aria-hidden="true"
			>
				{dataColumnSort.direction === "asc" ? "↑" : "↓"}
			</span>
		);
	}

	function getServerSortAria(
		column: string,
	): "ascending" | "descending" | "none" {
		if (dataColumnSort.columnId || sortState.column !== column) return "none";
		return sortState.direction === "asc" ? "ascending" : "descending";
	}

	function onServerSortKeyDown(
		event: ReactKeyboardEvent<HTMLTableCellElement>,
		column: string,
	) {
		if (event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		setServerSort(column);
	}

	function setServerSort(column: string) {
		setSort(column, ["columnSort"]);
	}

	function setDataSort(columnId: string) {
		const next =
			dataColumnSort.columnId !== columnId
				? `+${columnId}`
				: dataColumnSort.direction === "asc"
					? `-${columnId}`
					: null;
		updateViewQuery({
			columnSort: next,
			sort: null,
			...(sortState.column ? { cursor: null } : {}),
		});
	}

	function updateAggregation(patch: ViewQueryPatch) {
		updateViewQuery({ ...patch, aggregateCursor: null });
	}

	function setGroupedColumnSort(column: "value" | "count") {
		setAggregateSort(
			column === "value"
				? groupSort === "value-asc"
					? "value-desc"
					: "value-asc"
				: groupSort === "count-desc"
					? "count-asc"
					: "count-desc",
		);
	}

	function setAggregateLayout(layout: "tree" | "table") {
		updateAggregation({ aggregateView: layout === "tree" ? null : layout });
	}

	function renderGroupedSortIndicator(column: "value" | "count") {
		const isActive = groupSort.startsWith(column);
		return (
			<span
				className={`sort-indicator${isActive ? " sort-indicator--active" : ""}`}
				aria-hidden="true"
			>
				{isActive ? (groupSort.endsWith("asc") ? "↑" : "↓") : "⇅"}
			</span>
		);
	}

	function getGroupedSortAria(
		column: "value" | "count",
	): "ascending" | "descending" | "none" {
		if (!groupSort.startsWith(column)) return "none";
		return groupSort.endsWith("asc") ? "ascending" : "descending";
	}

	function setAggregateSort(nextSort: ObjectGroupSort) {
		updateAggregation({
			groupSort: nextSort === "count-desc" ? null : nextSort,
		});
	}

	function setAggregateMeasureSelection(
		nextMeasures: ObjectAggregateMeasureSelection[],
	) {
		const patch: ViewQueryPatch = {
			aggregate: nextMeasures.map(
				(measure) => `${measure.operation}:${measure.field}`,
			),
		};
		if (nextMeasures.length > 0) {
			if (activeGroupingField && !activeGroupingField.serverGroupBy)
				patch.groupBy = null;
			patch.search = null;
			patch.cursor = null;
		}
		updateAggregation(patch);
	}

	function setGroupingFields(nextFieldIds: string[]) {
		const nextFields = nextFieldIds.flatMap((id) =>
			groupingFields.filter((field) => field.id === id),
		);
		const patch: ViewQueryPatch = { groupBy: nextFieldIds, columnSort: null };
		if (nextFields.some((field) => !field.serverGroupBy))
			patch.aggregate = null;
		if (nextFields.some((field) => field.serverGroupBy)) {
			patch.search = null;
			patch.cursor = null;
		}
		updateAggregation(patch);
		if (nextFieldIds.length > 0) {
			setSelectedObjectIds([]);
		}
	}

	function toggleDataColumnPicker() {
		setColumnPickerOpen((current) => !current);
	}

	function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();

		if (!createSelectedClass) {
			showToast("Select a class before creating an object.", "error");
			return;
		}

		const parsedCollectionId = Number.parseInt(collectionId, 10);
		if (!Number.isFinite(parsedCollectionId) || parsedCollectionId < 1) {
			showToast("Collection is required.", "error");
			return;
		}

		let parsedData: unknown;
		try {
			parsedData = JSON.parse(dataInput);
		} catch {
			showToast("Object data must be valid JSON.", "error");
			return;
		}

		createMutation.mutate({
			name: name.trim(),
			description: description.trim(),
			data: parsedData,
			hubuum_class_id: createSelectedClass.id,
			collection_id: parsedCollectionId,
		});
	}

	function onSubmitShortcut(event: ReactKeyboardEvent<HTMLFormElement>) {
		if (
			event.key !== "Enter" ||
			!event.shiftKey ||
			event.altKey ||
			event.ctrlKey ||
			event.metaKey
		) {
			return;
		}

		const submitButton = event.currentTarget.querySelector<HTMLButtonElement>(
			"button[type='submit']:not(:disabled)",
		);
		if (!submitButton) {
			return;
		}

		event.preventDefault();
		event.currentTarget.requestSubmit(submitButton);
	}

	function onClassContextChange(nextClassId: string) {
		const params = new URLSearchParams(searchParams.toString());

		if (nextClassId) {
			params.set("classId", nextClassId);
		} else {
			params.delete("classId");
		}
		params.delete("cursor");
		params.delete("search");
		params.delete(OBJECT_SERVER_FILTERS_QUERY_KEY);
		for (const key of ["columns", "hidden", "raw", "columnSort"])
			params.delete(key);
		for (const key of OBJECT_AGGREGATION_QUERY_KEYS) params.delete(key);

		const query = params.toString();
		router.push(query ? `${pathname}?${query}` : pathname);
	}

	function updateServerFilters(nextFilters: ObjectServerFilter[]) {
		const params = new URLSearchParams(searchParams.toString());
		if (nextFilters.length > 0) {
			params.set(
				OBJECT_SERVER_FILTERS_QUERY_KEY,
				serializeObjectServerFilters(nextFilters),
			);
		} else {
			params.delete(OBJECT_SERVER_FILTERS_QUERY_KEY);
		}
		params.delete("cursor");
		params.delete("aggregateCursor");
		const query = params.toString();
		router.push(query ? `${pathname}?${query}` : pathname);
	}

	function toggleDataColumn(key: string, checked: boolean) {
		changeColumns((current) => {
			if (checked) {
				if (current.includes(key)) {
					return current;
				}
				return [...current, key].slice(0, MAX_SELECTED_DATA_COLUMNS);
			}
			return current.filter((currentKey) => currentKey !== key);
		});
	}

	function toggleComputedColumn(columnId: string, checked: boolean) {
		changeHidden((current) => {
			if (checked) {
				return current.filter((currentId) => currentId !== columnId);
			}
			return current.includes(columnId) ? current : [...current, columnId];
		});
	}

	function addCustomDataField(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();

		if (!customDataFieldsStorageKey) {
			showToast("Select a class before adding custom data fields.", "error");
			return;
		}

		const label = customDataFieldLabel.trim();
		const expression = customDataFieldExpression.trim();
		const paths = parseCustomDataFieldExpression(expression);
		if (!label) {
			showToast("Custom data field label is required.", "error");
			return;
		}
		if (paths.length === 0) {
			showToast("Enter at least one valid data path.", "error");
			return;
		}
		if (
			customDataFields.some(
				(field) => field.label.toLowerCase() === label.toLowerCase(),
			)
		) {
			showToast("A custom data field with that label already exists.", "error");
			return;
		}

		const id = `${CUSTOM_DATA_FIELD_ID_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
		const nextField: CustomDataField = {
			id,
			label,
			expression,
			paths,
			scope: "user",
		};
		const nextFields = [...customDataFields, nextField];
		if (!persistCustomDataFields(customDataFieldsStorageKey, nextFields)) {
			showToast("Could not save custom data fields in this browser.", "error");
			return;
		}

		setCustomDataFields(nextFields);
		changeColumns((current) =>
			current.includes(id) || current.length >= MAX_SELECTED_DATA_COLUMNS
				? current
				: [...current, id],
		);
		setCustomDataFieldLabel("");
		setCustomDataFieldExpression("");
		showToast("Custom data field added.", "success");
	}

	function deleteCustomDataField(fieldId: string) {
		const nextFields = customDataFields.filter(
			(candidate) => candidate.id !== fieldId,
		);
		if (!persistCustomDataFields(customDataFieldsStorageKey, nextFields)) {
			showToast("Could not save custom data fields.", "error");
			return;
		}

		setCustomDataFields(nextFields);
		changeColumns((current) =>
			current.filter((columnId) => columnId !== fieldId),
		);
	}

	function resetDataColumns() {
		changeColumns(
			dataColumnCandidates
				.slice(0, DEFAULT_SELECTED_DATA_COLUMN_COUNT)
				.map((column) => column.id),
		);
		changeHidden([]);
	}

	function clearDataColumns() {
		changeColumns([]);
		changeHidden(computedColumns.map((column) => column.id));
	}

	function renderCollection(value: number): string {
		const collectionName = collectionNameById.get(value);
		return collectionName ? `${collectionName} (#${value})` : `#${value}`;
	}
	const selectedCreateCollection =
		collectionSelection ??
		collectionDirectory.query.data?.items.find(
			(collection) => String(collection.id) === collectionId,
		);

	function renderCreateObjectForm() {
		return (
			<form
				className="stack"
				onSubmit={onSubmit}
				onKeyDownCapture={onSubmitShortcut}
			>
				<div className="form-grid">
					<label className="control-field">
						<span>Name</span>
						<input
							required
							value={name}
							onChange={(event) => setName(event.target.value)}
							placeholder="e.g. srv-web-01"
							disabled={!createSelectedClass}
						/>
					</label>

					<div className="control-field">
						<DirectoryIdField
							id="object-create-collection-id"
							label="Collection"
							directory={collectionDirectory}
							value={collectionId}
							required
							selectedName={selectedCreateCollection?.name}
							disabled={!createSelectedClass}
							onChange={(id, collection) => {
								setCollectionId(id);
								setCollectionSelection(collection ?? null);
							}}
						/>
					</div>

					<label className="control-field control-field--wide">
						<span>Description</span>
						<input
							required
							value={description}
							onChange={(event) => setDescription(event.target.value)}
							placeholder="Object description"
							disabled={!createSelectedClass}
						/>
					</label>

					<div className="control-field control-field--wide object-create-data-field">
						<ObjectCreateDataEditor
							value={dataInput}
							onChange={setDataInput}
							disabled={!createSelectedClass}
							validationEnabled={createSelectedClass?.validate_schema ?? false}
							schema={createSelectedClass?.json_schema}
							sampleData={serverFilterSampleData}
						/>
					</div>
				</div>

				<div className="form-actions">
					<button
						type="submit"
						disabled={createMutation.isPending || !createSelectedClass}
					>
						{createMutation.isPending ? "Creating..." : createObjectDialogLabel}
					</button>
				</div>
			</form>
		);
	}

	const aggregateTotal = objectAggregatesQuery.data?.totalCount;
	const compactResourceSummary =
		serverAggregationActive && !treeAggregationActive && aggregateTotal != null
			? [
					serverAggregateGroups.length === aggregateTotal
						? "Complete"
						: `${serverAggregateGroups.length}/${aggregateTotal}`,
					...buildResourceSummary({ selected: selectedObjectIds.length }),
				]
			: !serverAggregationActive && objectsQuery.data
				? [
						pageData?.totalCount == null
							? `${filteredObjects.length} ${searchTerm ? "shown" : "loaded"}`
							: `${filteredObjects.length}/${pageData.totalCount}`,
					]
				: undefined;
	const resourceSummary = treeAggregationActive
		? buildResourceSummary({ status: "Grouped tree" })
		: serverAggregationActive
			? objectAggregatesQuery.data
				? buildResourceSummary({
						loaded: serverAggregateGroups.length,
						loadedNoun: serverAggregateGroups.length === 1 ? "group" : "groups",
						total: objectAggregatesQuery.data.totalCount,
						selected: selectedObjectIds.length,
					})
				: parsedClassId
					? buildResourceSummary({ status: "Loading…" })
					: buildResourceSummary({ status: "No class selected" })
			: objectsQuery.data
				? buildResourceSummary({
						compactLoadedTotal: true,
						shown: searchTerm ? filteredObjects.length : null,
						shownLabel: "shown on page",
						loaded: objects.length,
						total: pageData?.totalCount,
						totalLabel: serverFilters.length ? "matches" : "total",
						selected: selectedObjectIds.length,
						details:
							hasAggregateView &&
							activeGroupingField &&
							!serverAggregationActive
								? [
										`${displayedGroups.length} group${displayedGroups.length === 1 ? "" : "s"}`,
									]
								: [],
					})
				: parsedClassId
					? buildResourceSummary({ status: "Loading…" })
					: buildResourceSummary({ status: "No class selected" });

	return (
		<div className="stack">
			<CreateModal
				open={isCreateModalOpen}
				title={createObjectDialogLabel}
				onClose={() => setCreateModalOpen(false)}
				panelClassName="object-create-modal-panel"
			>
				{renderCreateObjectForm()}
			</CreateModal>
			{selectedClassQuery.isError ? (
				<div className="error-banner">
					Could not resolve class #{parsedClassId}. The URL context was
					preserved; retry or choose another class.
				</div>
			) : null}

			<div
				className="card table-wrap resource-index objects-resource-index"
				data-layout={workspace.layout}
			>
				{!treeAggregationActive ? (
					<TableQueryStatus
						query={
							serverAggregationActive ? objectAggregatesQuery : objectsQuery
						}
					/>
				) : null}
				<TableQueryStatus query={selectedClassQuery} />
				<div className="table-header">
					<ResourceIndexHeading
						title="Objects"
						summary={resourceSummary}
						compactSummary={compactResourceSummary}
						pageSizePicker={
							parsedClassId ? (
								<select
									aria-label="Rows per page"
									title={`Change page size (currently ${effectiveFetchLimit} rows per page)`}
									value={pageSizes.value}
									onChange={(event) =>
										updateViewQuery(
											{
												limit: event.target.value,
												cursor: null,
												aggregateCursor: null,
											},
											"push",
										)
									}
								>
									{pageSizes.sizes.map((size) => (
										<option key={size} value={size}>
											{size} rows
										</option>
									))}
									<option value={MAX_PAGE_LIMIT_SENTINEL}>
										MAX ({pageSizes.maximum})
									</option>
								</select>
							) : null
						}
						createSection="objects"
						createLabel={createObjectLabel}
						context={
							<ResourcePicker
								kind="class"
								label="Objects class context"
								value={selectedClassId}
								selectedName={selectedClass?.name}
								onChange={onClassContextChange}
							/>
						}
					/>
					{!hasAggregateView && workspace.switcher}
					<div className="table-tools">
						<ViewMenu>
							{parsedClassId &&
							!objectsQuery.isPlaceholderData &&
							!objectsQuery.isLoading &&
							customDataFieldsReady ? (
								<SaveInvestigation kind="view" href={viewHref(viewParams)} />
							) : null}
							{treeAggregationActive ? null : hasAggregateView ? (
								<TableExportMenu
									view={groupedExportView}
									disabled={
										objectsQuery.isFetching || objectAggregatesQuery.isFetching
									}
								/>
							) : (
								<TableExportMenu
									view={objectExportView}
									scope="visible"
									disabled={objectsQuery.isFetching}
								/>
							)}
						</ViewMenu>
						<div className="object-column-picker" ref={columnPickerRef}>
							<button
								type="button"
								className="ghost object-column-picker-trigger"
								title="Columns"
								onClick={toggleDataColumnPicker}
								disabled={parsedClassId === null}
								aria-haspopup="dialog"
								aria-expanded={isColumnPickerOpen}
								aria-controls="object-columns-popover"
							>
								<IconColumns />
								<span>Columns</span>
								{activeStandardDataColumnCount +
								activeCustomDataColumnCount +
								activeComputedColumns.length ? (
									<span className="object-column-count">
										{activeStandardDataColumnCount +
											activeCustomDataColumnCount +
											activeComputedColumns.length}
									</span>
								) : null}
							</button>
							{isColumnPickerOpen ? (
								<div
									ref={columnMenuRef}
									id="object-columns-popover"
									className="object-column-menu card"
									role="dialog"
									aria-label="Object columns"
									style={
										{
											"--object-column-menu-width": columnMenuWidth,
										} as React.CSSProperties
									}
								>
									<div className="object-column-menu-header">
										<div>
											<strong>Visible columns</strong>
											<p className="muted">
												Choose up to {MAX_SELECTED_DATA_COLUMNS} data fields.
											</p>
										</div>
										<div className="object-column-menu-actions">
											<button
												type="button"
												className="ghost"
												onClick={resetDataColumns}
											>
												Reset
											</button>
											<button
												type="button"
												className="ghost"
												onClick={clearDataColumns}
											>
												Clear
											</button>
										</div>
									</div>
									<label className="object-column-option object-column-option--raw">
										<input
											type="checkbox"
											checked={showRawDataColumn}
											onChange={(event) =>
												searchParams.has("raw")
													? updateViewQuery({
															raw: event.target.checked ? "1" : "0",
														})
													: setShowRawDataColumn(event.target.checked)
											}
										/>
										<span>
											<strong>Raw data preview</strong>
											<small>{showRawDataColumn ? "shown" : "hidden"}</small>
										</span>
									</label>
									{computedColumns.length > 0 ? (
										<>
											<div className="object-column-section-heading">
												<strong>Computed fields</strong>
												<Link
													className="muted"
													href={`/classes/${parsedClassId}#computed-fields`}
												>
													Manage
												</Link>
											</div>
											<div className="object-column-options">
												{computedColumns.map((column) => {
													const checked = !hiddenComputedColumnIds.includes(
														column.id,
													);
													return (
														<label
															className="object-column-option"
															key={column.id}
														>
															<input
																type="checkbox"
																checked={checked}
																onChange={(event) =>
																	toggleComputedColumn(
																		column.id,
																		event.target.checked,
																	)
																}
																aria-label={`Show ${column.scope} computed field ${column.label}`}
															/>
															<span>
																<strong>{column.label}</strong>
																<small>
																	{column.scope} ·{" "}
																	{checked ? "shown" : "hidden"}
																</small>
															</span>
														</label>
													);
												})}
											</div>
										</>
									) : null}
									<div className="object-column-section-heading">
										<strong>Data fields</strong>
										<span className="muted">Class data</span>
									</div>
									{dataColumnCandidates.length === 0 ? (
										<p className="muted">No data fields loaded.</p>
									) : (
										<div className="object-column-options">
											{sortedDataColumnCandidates.map((column) => {
												const checked = selectedDataColumns.includes(column.id);
												const disabled =
													!checked &&
													activeDataColumns.length >= MAX_SELECTED_DATA_COLUMNS;
												return (
													<label
														key={column.id}
														className="object-column-option"
													>
														<input
															type="checkbox"
															checked={checked}
															disabled={disabled}
															onChange={(event) =>
																toggleDataColumn(
																	column.id,
																	event.target.checked,
																)
															}
														/>
														<span>
															<strong title={column.label}>
																{column.label}
															</strong>
															<small>
																{column.fromSchema
																	? "schema"
																	: `${column.count} loaded`}
															</small>
														</span>
													</label>
												);
											})}
										</div>
									)}
									<div className="object-column-section-heading">
										<strong>Custom fields</strong>
										<span className="muted">Only visible to you</span>
									</div>
									{customDataFields.length === 0 ? (
										<p className="muted">No custom data fields yet.</p>
									) : (
										<div className="object-column-options">
											{customDataFields.map((field) => {
												const checked = selectedDataColumns.includes(field.id);
												const disabled =
													!checked &&
													activeDataColumns.length >= MAX_SELECTED_DATA_COLUMNS;
												return (
													<div
														key={field.id}
														className="object-column-option object-column-option--custom"
													>
														<input
															type="checkbox"
															checked={checked}
															disabled={disabled}
															onChange={(event) =>
																toggleDataColumn(field.id, event.target.checked)
															}
															aria-label={`Show ${field.label}`}
														/>
														<span>
															<strong title={field.label}>{field.label}</strong>
															<small title={field.expression}>Only me</small>
														</span>
														<button
															type="button"
															className="ghost object-column-delete"
															onClick={() => deleteCustomDataField(field.id)}
															aria-label={`Delete ${field.label}`}
														>
															Delete
														</button>
													</div>
												);
											})}
										</div>
									)}
									<details className="custom-data-field-disclosure">
										<summary>Create a custom field</summary>
										<form
											className="custom-data-field-form"
											onSubmit={addCustomDataField}
										>
											<div className="custom-data-field-scope">
												<span className="muted">
													Saved to your account as a display preference.
												</span>
											</div>
											<label className="control-field">
												<span>Label</span>
												<input
													value={customDataFieldLabel}
													onChange={(event) =>
														setCustomDataFieldLabel(event.target.value)
													}
													placeholder="OS version"
												/>
											</label>
											<label className="control-field">
												<span>Paths</span>
												<input
													value={customDataFieldExpression}
													onChange={(event) =>
														setCustomDataFieldExpression(event.target.value)
													}
													placeholder="os.fedora.version|os.redhat.version|os.macos.version"
												/>
											</label>
											<p className="muted">
												Uses the first non-empty path. Escape literal dots or
												pipes with a backslash.
											</p>
											<button type="submit">Add custom field</button>
										</form>
									</details>
								</div>
							) : null}
						</div>
						<ObjectGroupingMenu
							fields={groupingFields}
							fieldIds={groupFieldIds}
							measureFields={aggregateMeasureFields}
							measures={aggregateMeasures}
							sort={groupSort}
							layout={aggregateLayout}
							onFieldsChange={setGroupingFields}
							onMeasuresChange={setAggregateMeasureSelection}
							onSortChange={setAggregateSort}
							onLayoutChange={setAggregateLayout}
							disabled={parsedClassId === null}
						/>
						<ObjectServerFilterMenu
							openFromFind={openFromFind}
							filters={serverFilters}
							dataFields={serverFilterDataFields}
							computedFields={serverFilterComputedFields}
							onChange={updateServerFilters}
							disabled={parsedClassId === null}
						/>
						<div className="object-export-search-tools">
							<TableFind
								resource="objects"
								disabled={serverAggregationActive}
							/>
						</div>
					</div>
				</div>
				{comparison.length ? (
					<ObjectComparison
						objects={comparison}
						close={() => setComparison([])}
					/>
				) : null}
				{selected.length > 0 && !objectsQuery.isPlaceholderData ? (
					<div className="investigation-actions selection-toolbar">
						<strong>{selected.length} selected</strong>
						<button
							type="button"
							disabled={selected.length < 2 || selected.length > 12}
							onClick={() => setComparison(selected)}
						>
							Compare
						</button>
						{selected.length > 12 ? (
							<small>Select up to 12 objects to compare.</small>
						) : null}
						<TableExportMenu
							view={{ ...objectExportView, rows: selected }}
							scope="selected"
						/>
						<button
							className="ghost"
							type="button"
							onClick={() => setSelectedObjectIds([])}
						>
							Clear selection
						</button>
					</div>
				) : null}
				{sharedComputedQuery.isError || personalComputedQuery.isError ? (
					<div className="muted" role="status">
						Some computed field definitions could not be loaded. Object data is
						still available.
					</div>
				) : null}
				{activeComputedColumns.some((column) => column.scope === "shared") &&
				objects.some(
					(objectItem) => objectItem.computed.shared.materialization_stale,
				) ? (
					<div className="table-scope-note" role="status">
						<span>
							<strong>Shared computed values are rebuilding.</strong> Displayed
							values may be stale until materialization finishes.
						</span>
					</div>
				) : null}
				{serverFilters.length > 0 ? (
					<fieldset
						className="server-filter-active object-filter-summary"
						aria-label="Active server filters"
					>
						{serverFilters.map((filter, index) => {
							const label = getObjectServerFilterLabel(filter);
							const text = `${label} ${filter.operator.replaceAll("_", " ")}${filter.value ? ` “${filter.value}”` : ""}`;
							return (
								<button
									key={getObjectServerFilterIdentity(filter)}
									type="button"
									className="ghost server-filter-chip"
									title={`Remove ${text}`}
									aria-label={`Remove ${text}`}
									onClick={() =>
										updateServerFilters(
											serverFilters.filter((_, i) => i !== index),
										)
									}
								>
									<span>{text}</span>
									<span aria-hidden="true">×</span>
								</button>
							);
						})}
					</fieldset>
				) : null}
				{dataColumnSort.columnId || hasAggregateView ? (
					<div className="table-scope-note" role="status">
						{dataColumnSort.columnId ? (
							<span>
								<strong>Loaded-page sort</strong> is active for a data field;
								standard columns sort the full server result.
							</span>
						) : null}
						{hasAggregateView && activeGroupingField ? (
							<span>
								<strong>Grouped by {groupingLabel}</strong>{" "}
								{serverAggregationActive
									? "across every object matching the server filters; counts are permission-aware and do not depend on the loaded object page."
									: `across the ${filteredObjects.length} loaded row${filteredObjects.length === 1 ? "" : "s"}; custom-field counts update when you change page.`}
							</span>
						) : null}
						{hasAggregateView && aggregateMeasures.length > 0 ? (
							<span>
								<strong>
									{aggregateMeasures.length} numeric measure
									{aggregateMeasures.length === 1 ? "" : "s"}
								</strong>{" "}
								calculated by the server across every matching object.
							</span>
						) : null}
					</div>
				) : null}

				{treeAggregationActive && parsedClassId !== null ? (
					<ObjectAggregateTree
						key={JSON.stringify([
							parsedClassId,
							serverGroupBy,
							aggregateMeasureSignature,
							groupSort,
							effectiveFetchLimit,
							serverFilterSignature,
						])}
						request={{
							classId: parsedClassId,
							groupBy: serverGroupBy,
							measures: aggregateMeasures,
							sort: toObjectAggregateSort(groupSort),
							limit: effectiveFetchLimit,
							filters: serverFilters,
						}}
						fieldLabels={activeGroupingFields.map((field) => field.label)}
						measureLabels={aggregateMeasureFieldLabels}
						collectionNames={collectionNameById}
					/>
				) : null}
				{parsedClassId === null ? (
					<div className="muted">Select a class to load its objects.</div>
				) : treeAggregationActive ? null : serverAggregationActive &&
					objectAggregatesQuery.isLoading ? (
					<div>Loading object aggregates...</div>
				) : serverAggregationActive &&
					objectAggregatesQuery.isError &&
					!objectAggregatesQuery.data ? (
					<div className="error-banner">
						Failed to aggregate objects.{" "}
						{objectAggregatesQuery.error instanceof Error
							? objectAggregatesQuery.error.message
							: "Unknown error"}
					</div>
				) : !serverAggregationActive && objectsQuery.isLoading ? (
					<div>Loading objects...</div>
				) : !serverAggregationActive &&
					objectsQuery.isError &&
					!objectsQuery.data ? (
					<div className="error-banner">
						Failed to load objects.{" "}
						{objectsQuery.error instanceof Error
							? objectsQuery.error.message
							: "Unknown error"}
					</div>
				) : hasAggregateView && displayedGroups.length === 0 ? (
					<EmptyState
						title="No aggregate groups match this query."
						description={
							serverAggregationActive
								? "Change or clear the server filters to broaden the aggregation."
								: "Change page or choose another grouping field."
						}
						action={
							serverFilters.length > 0 ? (
								<button type="button" onClick={() => updateServerFilters([])}>
									Clear server filters
								</button>
							) : undefined
						}
					/>
				) : !hasAggregateView && filteredObjects.length === 0 ? (
					<EmptyState
						title={
							searchTerm
								? `No loaded objects match "${searchTerm}".`
								: serverFilters.length > 0
									? "No objects match the server filters."
									: "No objects available in the selected class."
						}
						description={
							searchTerm
								? "Clear Find on page to return to the current server result."
								: serverFilters.length > 0
									? "Change or clear the server filters to broaden the class query."
									: "Create an object to start populating this class."
						}
						action={
							searchTerm ? (
								<div className="action-row">
									<button
										type="button"
										onClick={() => updateViewQuery({ search: null }, "push")}
									>
										Clear Find on page
									</button>
									{(pageData?.nextCursor ||
										pageData?.prevCursor ||
										pagination.cursor) && (
										<button
											type="button"
											className="ghost"
											onClick={() => {
												openFromFind.current?.(searchTerm);
												updateViewQuery({ search: null }, "push");
											}}
										>
											Clear Find and open server filters
										</button>
									)}
								</div>
							) : serverFilters.length > 0 ? (
								<button type="button" onClick={() => updateServerFilters([])}>
									Clear server filters
								</button>
							) : (
								<button
									type="button"
									onClick={() => setCreateModalOpen(true)}
									disabled={!selectedClass}
								>
									{createObjectLabel}
								</button>
							)
						}
					/>
				) : hasAggregateView ? (
					<section
						className="object-table-scroll object-grouped-table-scroll"
						aria-label={
							serverAggregationActive ? "Object aggregates" : "Grouped objects"
						}
					>
						<table className="object-grouped-table">
							<caption className="sr-only">
								{activeGroupingField
									? `Objects grouped by ${groupingLabel}`
									: "Global object measures"}
							</caption>
							<thead>
								<tr>
									{groupColumns.map((column, index) => (
										<th
											key={column.id}
											aria-sort={
												index === 0 ? getGroupedSortAria("value") : undefined
											}
										>
											{index === 0 && activeGroupingField ? (
												<button
													type="button"
													className="table-sort-button"
													title={
														activeGroupingFields.length > 1
															? "Sort by all grouping fields in order"
															: undefined
													}
													onClick={() => setGroupedColumnSort("value")}
												>
													{column.label}
													{renderGroupedSortIndicator("value")}
												</button>
											) : (
												column.label
											)}
										</th>
									))}
									<th aria-sort={getGroupedSortAria("count")}>
										<button
											type="button"
											className="table-sort-button"
											onClick={() => setGroupedColumnSort("count")}
										>
											Count{renderGroupedSortIndicator("count")}
										</button>
									</th>
									{aggregateMeasures.map((measure) => (
										<th key={measure.id}>
											{formatObjectAggregateMeasureLabel(
												measure.operation,
												aggregateMeasureFieldLabels.get(measure.field) ??
													measure.field,
											)}
										</th>
									))}
									{serverAggregationActive ? null : <th>Examples</th>}
								</tr>
							</thead>
							<tbody>
								{displayedGroups.map((group) => (
									<tr key={group.id}>
										{groupColumns.map((column, index) => (
											<td key={column.id} title={group.dimensions[index]}>
												{group.dimensions[index] ?? "—"}
											</td>
										))}
										<td className="object-group-count">
											{group.aggregate && parsedClassId !== null ? (
												<ObjectAggregateCount
													request={{
														classId: parsedClassId,
														filters: serverFilters,
														limit: effectiveFetchLimit,
													}}
													row={group.aggregate}
													fieldLabels={groupColumns.map(
														(column) => column.label,
													)}
													collectionNames={collectionNameById}
												/>
											) : (
												group.count
											)}
										</td>
										{aggregateMeasures.map((measure, index) => {
											const result = group.measures?.[index];
											return (
												<td
													className="object-group-measure"
													key={measure.id}
													title={
														result
															? `${result.valueCount} contributing · ${result.skippedCount} skipped`
															: undefined
													}
												>
													{result?.displayValue ?? "—"}
													{result ? (
														<small>
															{result.valueCount} used · {result.skippedCount}{" "}
															skipped
														</small>
													) : null}
												</td>
											);
										})}
										{serverAggregationActive ? null : (
											<td>
												<div className="object-group-examples">
													{(group.rows ?? []).slice(0, 3).map((objectItem) => (
														<Link
															key={objectItem.id}
															href={`/objects/${objectItem.hubuum_class_id}/${objectItem.id}`}
														>
															{objectItem.name}
														</Link>
													))}
													{(group.rows?.length ?? 0) > 3 ? (
														<span>+{(group.rows?.length ?? 0) - 3} more</span>
													) : null}
												</div>
											</td>
										)}
									</tr>
								))}
							</tbody>
						</table>
					</section>
				) : (
					<LoadedObjects.Provider value={tableContext}>
						<div className="inventory-canvas">
							<p className="table-scroll-hint">
								Swipe for more columns. Names stay pinned.
							</p>
							<section
								className="object-table-scroll"
								aria-label="Objects table"
							>
								<table
									id="objects-table"
									ref={keyboardNav.tableRef}
									aria-busy={objectsQuery.isFetching}
									inert={objectsQuery.isPlaceholderData}
								>
									<caption className="sr-only">Objects</caption>
									<colgroup>
										<col
											className="object-select-column"
											data-column-key="select"
										/>
										<col className="object-id-column" data-column-key="id" />
										<col
											className="object-name-column"
											data-column-key="name"
										/>
										<col
											className="object-collection-column"
											data-column-key="collection"
										/>
										<col
											className="object-description-column"
											data-column-key="description"
										/>
										{activeDataColumns.map((column) => (
											<col
												key={column.id}
												className="object-promoted-data-column"
												data-column-key={`data:${column.id}`}
											/>
										))}
										{activeComputedColumns.map((column) => (
											<col
												key={column.id}
												className="object-promoted-data-column"
												data-column-key={`computed:${column.id}`}
											/>
										))}
										{showRawDataColumn ? (
											<col
												className="object-data-column"
												data-column-key="raw-data"
											/>
										) : null}
									</colgroup>
									<thead>
										<tr>
											<th className="check-col" data-column-key="select">
												<input
													type="checkbox"
													aria-label="Select all objects"
													checked={allSelected}
													onChange={(event) =>
														shiftSelect.handleSelectAll(event.target.checked)
													}
												/>
											</th>
											<th
												className="sortable"
												data-column-key="id"
												title="Sort all matching objects by ID"
												aria-sort={getServerSortAria("id")}
												tabIndex={0}
												onClick={() => setServerSort("id")}
												onKeyDown={(event) => onServerSortKeyDown(event, "id")}
											>
												ID{renderSortIndicator("id")}
											</th>
											<th
												className="sortable"
												data-column-key="name"
												title="Sort all matching objects by name"
												aria-sort={getServerSortAria("name")}
												tabIndex={0}
												onClick={() => setServerSort("name")}
												onKeyDown={(event) =>
													onServerSortKeyDown(event, "name")
												}
											>
												Name{renderSortIndicator("name")}
											</th>
											<th
												className="sortable"
												data-column-key="collection"
												title="Sort all matching objects by collection"
												aria-sort={getServerSortAria("collection_id")}
												tabIndex={0}
												onClick={() => setServerSort("collection_id")}
												onKeyDown={(event) =>
													onServerSortKeyDown(event, "collection_id")
												}
											>
												Collection{renderSortIndicator("collection_id")}
											</th>
											<th
												className="sortable"
												data-column-key="description"
												title="Sort all matching objects by description"
												aria-sort={getServerSortAria("description")}
												tabIndex={0}
												onClick={() => setServerSort("description")}
												onKeyDown={(event) =>
													onServerSortKeyDown(event, "description")
												}
											>
												Description{renderSortIndicator("description")}
											</th>
											{activeDataColumns.map((column) => {
												const path = toServerFilterDataPath(
													column.paths[0],
												)?.join(",");
												const heading = dataColumnHeadings.get(column.id) ?? {
													context: "",
													label: column.label,
												};
												return (
													<th
														key={column.id}
														className="object-data-field-heading"
														data-column-key={`data:${column.id}`}
														title={`${column.label} — sorts loaded rows`}
														aria-sort={
															dataColumnSort.columnId === column.id
																? dataColumnSort.direction === "asc"
																	? "ascending"
																	: "descending"
																: "none"
														}
													>
														<div className="object-column-controls">
															<button
																type="button"
																className="object-column-sort"
																onClick={() => setDataSort(column.id)}
																aria-label={`Sort loaded rows by ${column.label}`}
															>
																{column.source === "custom" ? (
																	<span
																		className="object-data-field-icon"
																		aria-hidden="true"
																	>
																		<IconDataField />
																	</span>
																) : null}
																{heading.context ? (
																	<>
																		<span className="object-column-heading-context">
																			{heading.context}
																		</span>
																		<span
																			className="object-column-heading-separator"
																			aria-hidden="true"
																		>
																			·
																		</span>
																	</>
																) : null}
																<span className="object-column-heading-label">
																	<span className="object-column-heading-name">
																		{heading.label}
																	</span>
																	{renderDataSortIndicator(column.id)}
																</span>
															</button>
															{column.source === "data" ? (
																<ColumnFilter
																	active={serverFilters.some(
																		(filter) =>
																			filter.field === "json_data" &&
																			filter.path?.join(",") === path,
																	)}
																	field={{
																		label: column.label,
																		path: column.paths[0],
																		value: undefined,
																	}}
																/>
															) : null}
														</div>
													</th>
												);
											})}
											{activeComputedColumns.map((column) => {
												const sortColumn = `computed.${column.scope}.${column.key}`;
												return (
													<th
														key={column.id}
														className="sortable object-data-field-heading object-computed-field-heading"
														data-column-key={`computed:${column.id}`}
														title={`Sort all matching objects by ${column.scope === "shared" ? "shared" : "personal"} computed field ${column.label}`}
														aria-sort={getServerSortAria(sortColumn)}
														tabIndex={0}
														onClick={() => setServerSort(sortColumn)}
														onKeyDown={(event) =>
															onServerSortKeyDown(event, sortColumn)
														}
													>
														<span
															className="object-data-field-icon"
															aria-hidden="true"
														>
															{column.scope === "shared" ? (
																<IconSharedComputedField />
															) : (
																<IconPersonalComputedField />
															)}
														</span>
														<span className="sr-only">
															{column.scope === "shared"
																? "Shared"
																: "Personal"}{" "}
															computed field:{" "}
														</span>
														<span className="object-column-heading-name">
															{column.label}
															{renderSortIndicator(sortColumn)}
														</span>
													</th>
												);
											})}
											{showRawDataColumn ? (
												<th
													className="object-raw-data-heading"
													data-column-key="raw-data"
												>
													Data
												</th>
											) : null}
										</tr>
									</thead>
									<tbody>
										{displayedObjects.map((objectItem, index) => {
											const isSelected = selectedObjectIds.includes(
												objectItem.id,
											);
											const isFocused = keyboardNav.focusedId === objectItem.id;
											const rowClassName = [
												isSelected ? "table-row-selected" : "",
												isFocused ? "table-row-focused" : "",
											]
												.filter(Boolean)
												.join(" ");

											return (
												<Fragment key={objectItem.id}>
													<tr
														data-inspecting={
															workspace.activeIndex === index || undefined
														}
														className={rowClassName}
														data-table-row-index={index}
													>
														<td className="check-col" data-column-key="select">
															<input
																type="checkbox"
																aria-label={`Select object ${objectItem.name}`}
																checked={isSelected}
																onChange={(event) =>
																	shiftSelect.handleClick(
																		objectItem.id,
																		event.target.checked,
																		(event.nativeEvent as MouseEvent).shiftKey,
																	)
																}
															/>
														</td>
														<td data-column-key="id">{objectItem.id}</td>
														<td data-column-key="name">
															<div className="object-name-cell">
																<PeekButton
																	resource={objectResource(objectItem)}
																	name={objectItem.name}
																	rows={previewRows}
																/>
																<Link
																	href={`/objects/${objectItem.hubuum_class_id}/${objectItem.id}`}
																	className="row-link"
																	title={objectItem.name}
																>
																	{objectItem.name}
																</Link>
																<Link
																	href={`/relations/objects?classId=${objectItem.hubuum_class_id}&objectId=${objectItem.id}&objectView=reachable`}
																	className="object-row-connections-link"
																	aria-label={`Open connections for ${objectItem.name}`}
																	title="Open connections"
																>
																	<IconConnections />
																</Link>
															</div>
														</td>
														<td data-column-key="collection">
															{renderCollection(objectItem.collection_id)}
														</td>
														<td
															className="object-description-cell"
															data-column-key="description"
															title={objectItem.description || undefined}
														>
															{objectItem.description || "-"}
														</td>
														{activeDataColumns.map((column) => {
															const path =
																column.paths.find(
																	(path) =>
																		!isEmptyDataValue(
																			getValueAtDataPath(objectItem.data, path),
																		),
																) ?? column.paths[0];
															const value = getValueAtDataPath(
																objectItem.data,
																path,
															);
															return (
																<td
																	key={column.id}
																	className="object-data-field-cell"
																>
																	<FieldValue
																		item={objectItem}
																		field={{ path, label: column.label, value }}
																	>
																		{value === null
																			? "null"
																			: value === ""
																				? '""'
																				: renderPromotedDataValue(value)}
																	</FieldValue>
																</td>
															);
														})}
														{activeComputedColumns.map((column) => {
															const result = getComputedColumnResult(
																objectItem,
																column,
															);
															return (
																<td
																	key={column.id}
																	className="object-data-field-cell"
																	data-column-key={`computed:${column.id}`}
																	title={
																		result.error
																			? `${result.error.code}: ${result.error.message}`
																			: undefined
																	}
																>
																	{result.error ? (
																		<span className="error-banner">Error</span>
																	) : (
																		<FieldValue
																			item={objectItem}
																			field={{
																				path: [],
																				computed: column,
																				label: column.label,
																				value: result.value,
																			}}
																		>
																			{renderPromotedDataValue(result.value)}
																		</FieldValue>
																	)}
																</td>
															);
														})}
														{showRawDataColumn ? (
															<td className="data-cell">
																{renderObjectDataPreview(
																	objectItem,
																	activeDataColumns.flatMap(
																		(column) => column.paths,
																	),
																)}
															</td>
														) : null}
													</tr>
													{workspace.inline(
														index,
														5 +
															activeDataColumns.length +
															activeComputedColumns.length +
															Number(showRawDataColumn),
													)}
												</Fragment>
											);
										})}
									</tbody>
								</table>
							</section>
							{workspace.panel}
						</div>
					</LoadedObjects.Provider>
				)}
				{treeAggregationActive ? null : serverAggregationActive &&
					objectAggregatesQuery.data ? (
					objectAggregatesQuery.data.nextCursor ||
					aggregateCursor ||
					aggregatePagination.hasPrevPage ||
					objectAggregatesQuery.data.prevCursor ? (
						<TablePagination
							busy={
								serverAggregationActive
									? objectAggregatesQuery.isFetching
									: objectsQuery.isFetching
							}
							hasNextPage={Boolean(objectAggregatesQuery.data.nextCursor)}
							hasPrevPage={
								aggregatePagination.hasPrevPage ||
								Boolean(objectAggregatesQuery.data.prevCursor)
							}
							onNextPage={() => {
								const nextCursor = objectAggregatesQuery.data?.nextCursor;
								if (nextCursor) aggregatePagination.goToNextPage(nextCursor);
							}}
							onPrevPage={() =>
								aggregatePagination.goToPrevPage(
									objectAggregatesQuery.data?.prevCursor ?? undefined,
								)
							}
							canGoFirst={Boolean(aggregateCursor)}
							onFirstPage={aggregatePagination.goToFirstPage}
							currentCount={serverAggregateGroups.length}
							totalCount={objectAggregatesQuery.data.totalCount}
						/>
					) : null
				) : pageData &&
					(pageData.nextCursor ||
						pageData.prevCursor ||
						pagination.hasPrevPage) ? (
					<TablePagination
						busy={
							serverAggregationActive
								? objectAggregatesQuery.isFetching
								: objectsQuery.isFetching
						}
						hasNextPage={!!pageData.nextCursor}
						hasPrevPage={pagination.hasPrevPage || !!pageData.prevCursor}
						onNextPage={() =>
							pageData.nextCursor &&
							pagination.goToNextPage(pageData.nextCursor)
						}
						onPrevPage={() =>
							pagination.goToPrevPage(pageData.prevCursor ?? undefined)
						}
						onFirstPage={pagination.goToFirstPage}
						currentCount={objects.length}
						totalCount={pageData.totalCount}
					/>
				) : null}
			</div>
		</div>
	);
}

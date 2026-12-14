"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, type ReactNode, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { CreateModal } from "@/components/create-modal";
import { fetchClassObjectSamples } from "@/lib/api/class-objects";
import type {
	HubuumObject,
	HubuumObjectComputedResponse,
} from "@/lib/api/generated/models";
import {
	bucketLabel,
	distribution,
	type Field,
	fieldFilter,
} from "@/lib/inventory-fields";
import { MAX_SELECTED_DATA_COLUMNS, readStringList } from "@/lib/investigation";
import { getObjectDataValue } from "@/lib/object-data-editing";
import {
	OBJECT_SERVER_FILTERS_QUERY_KEY,
	toServerFilterDataPath,
} from "@/lib/object-server-filters";
import { resourceHistoryHref } from "@/lib/resource-history";
import { useToast } from "@/lib/toast-context";
import { readCachedSetting } from "@/lib/user-settings-client";
import { PORTABLE_USER_SETTING_KEYS } from "@/lib/user-settings-types";

export type ObjectTableContext = {
	rows: HubuumObjectComputedResponse[];
	columns: string[];
};
export const LoadedObjects = createContext<ObjectTableContext | null>(null);

function valueAt(item: HubuumObject, field: Field) {
	if (field.computed) {
		const { scope, key } = field.computed;
		return (item as HubuumObjectComputedResponse).computed?.[scope]?.values[
			key
		];
	}
	return getObjectDataValue(
		item.data,
		field.path.map((key) =>
			/^\[\d+\]$/.test(key) ? Number(key.slice(1, -1)) : key,
		),
	).value;
}

type ActionProps = { item: HubuumObject; field: Field };

function Actions({
	item,
	field,
	close,
	initialDistribution,
}: { close: () => void; initialDistribution: boolean } & ActionProps) {
	const [show, setShow] = useState(initialDistribution);
	const [historyOpen, setHistoryOpen] = useState(false);
	const history = useQuery({
		queryKey: ["field-history", item.hubuum_class_id, item.id],
		queryFn: async () => {
			const { fetchResourceHistoryPage } = await import("@/lib/api/events");
			return fetchResourceHistoryPage({
				type: "object",
				classId: item.hubuum_class_id,
				objectId: item.id,
			});
		},
		enabled: historyOpen,
		retry: false,
		gcTime: 0,
	});
	const table = useContext(LoadedObjects);
	const rows = table?.rows;
	const router = useRouter();
	const { showToast } = useToast();
	const search = useSearchParams();
	const path = usePathname();
	const classId = item.hubuum_class_id;
	const params =
		path === "/objects" && search.get("classId") === String(classId)
			? new URLSearchParams(search)
			: new URLSearchParams({ classId: String(classId) });
	const sample = useQuery({
		queryKey: ["preview-sample", classId],
		queryFn: () => fetchClassObjectSamples(classId),
		enabled: show && !rows,
		retry: false,
	});
	const values = (rows ?? sample.data ?? []).map((row) => valueAt(row, field));
	const buckets = distribution(values, field.computed);
	const key = JSON.stringify(field.path);
	const columns =
		table?.columns ??
		readStringList(params.get("columns")) ??
		readStringList(
			readCachedSetting(PORTABLE_USER_SETTING_KEYS.objectDataColumns(classId)),
		) ??
		[];
	const include = fieldFilter(params, field);
	const exclude = fieldFilter(params, field, true);
	const currentFilters = params.get(OBJECT_SERVER_FILTERS_QUERY_KEY);
	const included = include !== null && include === currentFilters;
	const excluded = exclude !== null && exclude === currentFilters;
	const group = field.computed
		? `computed:${field.computed.scope}:${field.computed.key}`
		: `data:${key}`;
	function apply(name: string, value: string | null) {
		if (!value) return;
		params.set(name, value);
		if (name !== "columns") {
			params.delete("cursor");
			params.delete("aggregateCursor");
		}
		if (name === "groupBy") params.delete("search");
		close();
		router.push(`/objects?${params}`, { scroll: false });
	}
	const text =
		typeof field.value === "string" ? field.value : JSON.stringify(field.value);
	return createPortal(
		<CreateModal
			open
			title={field.label}
			onClose={close}
			panelClassName="field-dialog"
		>
			<div className="stack">
				{!initialDistribution ? (
					<>
						<strong className="field-text">{text || '""'}</strong>
						<div className="investigation-actions">
							<button
								type="button"
								disabled={!include || included}
								onClick={() => apply(OBJECT_SERVER_FILTERS_QUERY_KEY, include)}
							>
								{included ? "Already filtered" : "Filter to value"}
							</button>
							<button
								type="button"
								className="ghost"
								disabled={!exclude || excluded}
								onClick={() => apply(OBJECT_SERVER_FILTERS_QUERY_KEY, exclude)}
							>
								{excluded ? "Already excluded" : "Exclude value"}
							</button>
							<button
								type="button"
								className="ghost"
								disabled={
									!field.computed && !toServerFilterDataPath(field.path)
								}
								onClick={() => apply("groupBy", group)}
							>
								Group by field
							</button>
							{!field.computed ? (
								<button
									type="button"
									className="ghost"
									disabled={
										columns.includes(key) ||
										columns.length >= MAX_SELECTED_DATA_COLUMNS
									}
									onClick={() =>
										apply("columns", JSON.stringify([...columns, key]))
									}
								>
									{columns.includes(key)
										? "Already a column"
										: columns.length >= MAX_SELECTED_DATA_COLUMNS
											? "Six columns in use"
											: "Add as table column"}
								</button>
							) : null}
							<button
								type="button"
								className="ghost"
								onClick={async () => {
									try {
										await navigator.clipboard.writeText(text);
										showToast("Value copied.", "success");
										close();
									} catch {
										showToast("Clipboard unavailable.", "error");
									}
								}}
							>
								Copy value
							</button>
							{!field.computed ? (
								<button
									type="button"
									className="ghost"
									aria-expanded={historyOpen}
									onClick={() => setHistoryOpen(!historyOpen)}
								>
									View change history
								</button>
							) : null}
							<Link
								className="link-chip"
								href={resourceHistoryHref({
									type: "object",
									classId,
									objectId: item.id,
								})}
								onClick={close}
							>
								Object history
							</Link>
							<button
								type="button"
								className="ghost"
								onClick={() => setShow(!show)}
							>
								{show ? "Hide" : "Show"} distribution
							</button>
						</div>
						{!include ? (
							<p className="muted">
								Check the server filter limit, field path or value. Only
								supported fields can be queried.
							</p>
						) : null}
					</>
				) : null}
				{historyOpen ? (
					history.isError ? (
						<p role="alert">Field history unavailable.</p>
					) : !history.data ? (
						<p role="status">Loading history…</p>
					) : (
						<>
							<p>
								Field values in the last {history.data.items.length} visible
								object versions
							</p>
							<ul className="investigation-list">
								{history.data.items.map((record) => {
									if (
										!("data" in record) ||
										record.hubuum_class_id !== classId ||
										record.id !== item.id
									)
										return null;
									const value = valueAt(record, field);
									return (
										<li key={record.history_id}>
											<Link
												onClick={close}
												href={resourceHistoryHref(
													{ type: "object", objectId: item.id, classId },
													record.valid_from,
													record.history_id,
												)}
											>
												{new Date(record.valid_from).toLocaleString()}
											</Link>{" "}
											· {JSON.stringify(value) ?? "Missing"}
										</li>
									);
								})}
							</ul>
						</>
					)
				) : null}
				{show ? (
					sample.isError && !rows ? (
						<p role="alert">Sample unavailable.</p>
					) : !rows && sample.isPending ? (
						<p>Loading…</p>
					) : (
						<>
							<p>
								{values.length}{" "}
								{rows ? "visible rows" : "sampled objects in this class"} ·{" "}
								{values.length - buckets.reduce((sum, b) => sum + b.count, 0)}{" "}
								missing or non-scalar. Choose a category or range to filter on
								the server.
							</p>
							{buckets.map((bucket) => {
								const filter = fieldFilter(
									params,
									{ ...field, value: bucket.value },
									false,
									bucket.range,
								);
								return (
									<button
										type="button"
										key={bucketLabel(bucket)}
										disabled={!filter || filter === currentFilters}
										className="ghost distribution-choice"
										onClick={() =>
											apply(OBJECT_SERVER_FILTERS_QUERY_KEY, filter)
										}
									>
										<span>{bucketLabel(bucket)}</span>
										<meter
											aria-hidden="true"
											min={0}
											max={values.length}
											value={bucket.count}
										/>
										<strong>{bucket.count}</strong>
									</button>
								);
							})}
						</>
					)
				) : null}
			</div>
		</CreateModal>,
		document.body,
	);
}

export function FieldValue({
	item,
	field,
	children,
}: { children: ReactNode } & ActionProps) {
	const [open, setOpen] = useState(false);
	if (field.value === undefined) return children;
	return (
		<>
			<button
				type="button"
				className="ghost field-trigger"
				aria-haspopup="dialog"
				title={`Actions for ${field.label}`}
				onClick={() => setOpen(true)}
			>
				{children}
			</button>
			{open ? (
				<Actions
					item={item}
					field={field}
					initialDistribution={false}
					close={() => setOpen(false)}
				/>
			) : null}
		</>
	);
}

export function ColumnFilter({
	field,
	active,
}: {
	field: Field;
	active: boolean;
}) {
	const [open, setOpen] = useState(false);
	const rows = useContext(LoadedObjects)?.rows;
	if (
		!rows?.some((row) => {
			const value = valueAt(row, field);
			return (
				value === null || (value !== undefined && typeof value !== "object")
			);
		})
	)
		return null;
	const label = `Filter ${field.label} by value${active ? " (filter active)" : ""}`;
	return (
		<>
			<button
				type="button"
				className="object-column-filter"
				data-active={active}
				title={`${label} · Show distribution of ${rows.length} visible rows`}
				aria-label={label}
				aria-haspopup="dialog"
				aria-expanded={open}
				onClick={() => setOpen(true)}
			>
				<svg viewBox="0 0 16 16" aria-hidden="true">
					<path
						d="M1.5 2.5h13l-5 6v4l-3 1v-5z"
						fill={active ? "currentColor" : "none"}
						stroke="currentColor"
						strokeWidth="1.4"
						strokeLinejoin="round"
					/>
				</svg>
			</button>
			{open ? (
				<Actions
					item={rows[0]}
					field={field}
					initialDistribution
					close={() => setOpen(false)}
				/>
			) : null}
		</>
	);
}

"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { WorkbenchDivider } from "@/components/workbench-divider";
import { FieldValue, LoadedObjects } from "@/components/field-actions";
import { HistoricalResourceContext } from "@/components/historical-resource-context";
import { HistoryComparison } from "@/components/history-comparison";
import {
	CopyLink,
	type Investigation,
	SaveInvestigation,
	stepLabel,
} from "@/components/investigations";
import { PinButton } from "@/components/pin-button";
import { fetchClassObjectSamples } from "@/lib/api/class-objects";
import type { HubuumObject } from "@/lib/api/generated/models";
import {
	classMembers,
	comparableFields,
	neighbors,
	readResource,
} from "@/lib/api/inventory";
import { unusualFields } from "@/lib/inventory-fields";
import {
	appendStep,
	destination,
	type InventoryLayout,
	type Resource,
	resourceId,
	type Step,
	trailHref,
} from "@/lib/investigation";
import { getObjectDataValue } from "@/lib/object-data-editing";
import {
	flattenObjectPropertyEntries,
	groupPropertyEntries,
	type ObjectPropertyEntry,
} from "@/lib/object-property-entries";
import { resourceHistoryHref } from "@/lib/resource-history";
import { useDialogAccessibility } from "@/lib/use-dialog-accessibility";
import {
	useSheetViewport,
	useWorkbenchFocus,
	useWorkbenchView,
} from "@/lib/use-workbench";

function useResource(resource: Resource, at?: string, enabled = true) {
	return useQuery({
		queryKey: ["preview", resource, at],
		queryFn: ({ signal }) => readResource(resource, at, signal),
		enabled,
		retry: false,
		staleTime: at ? 30000 : 0,
		gcTime: at ? 30000 : 0,
	});
}

function Connection({
	step,
	at,
	follow,
	context,
}: {
	step: Step;
	at?: string;
	follow: (step: Step) => void;
	context?: "Class" | "Collection" | "Parent";
}) {
	const query = useResource(step.resource, at, !step.name);
	if (context) {
		const id = resourceId(step.resource);
		const name = step.name ?? query.data?.name;
		const label = `${step.resource.type} #${id}`;
		return (
			<span className="preview-context">
				<span aria-hidden="true">·</span>
				{context}
				<button
					type="button"
					className="ghost"
					title={name ? `${name} · ${label}` : label}
					aria-label={name ? `${name} ${label}` : label}
					onClick={() => follow(step)}
				>
					{name ?? `#${id}`}
				</button>
			</span>
		);
	}
	return (
		<button
			type="button"
			className="ghost preview-link"
			onClick={() => follow(step)}
		>
			<span>{step.name ?? query.data?.name ?? stepLabel(step)}</span>
			<small>
				{step.resource.type} #{resourceId(step.resource)} →
			</small>
		</button>
	);
}

function Connections({
	scope,
	follow,
	members = false,
	center,
}: {
	scope: Resource;
	follow: (step: Step) => void;
	members?: boolean;
	center?: string;
}) {
	const [page, setPage] = useState(0);
	const query = useQuery({
		queryKey: ["connections", scope, members],
		queryFn: ({ signal }) =>
			members && scope.type === "class"
				? classMembers(scope.classId)
				: neighbors(scope, signal),
		retry: false,
		gcTime: 0,
	});
	if (center !== undefined && query.isSuccess) {
		const { items, partial } = query.data;
		const start = Math.min(
			page * 4,
			Math.max(0, Math.ceil(items.length / 4) - 1) * 4,
		);
		const visible = items.slice(start, start + 4);
		const split = Math.ceil(visible.length / 2);
		const branch = (steps: Step[]) => (
			<div className="trail-branch">
				{steps.map((step) => (
					<Connection
						key={destination(step.resource)}
						step={step}
						follow={follow}
					/>
				))}
			</div>
		);
		return (
			<section className="trail-map" aria-label="Direct connections">
				<div className="trail-nodes">
					{branch(visible.slice(0, split))}
					<div className="trail-root">
						<ResourceMark type={scope.type} />
						<strong>{center}</strong>
						<small>
							{scope.type} #{resourceId(scope)}
						</small>
					</div>
					{branch(visible.slice(split))}
				</div>
				<div className="trail-range">
					{items.length > 4 ? (
						<button
							type="button"
							className="ghost"
							disabled={!start}
							onClick={() => setPage(start / 4 - 1)}
						>
							Previous connections
						</button>
					) : null}
					<span role="status">
						{items.length > 4 && `${start + 1}–${start + visible.length} of `}
						{!items.length
							? "No visible connections"
							: `${items.length} ${items.length === 1 ? "direct connection" : "direct connections"}`}
						{partial ? " · Open this resource for more" : ""}
					</span>
					{items.length > 4 ? (
						<button
							type="button"
							className="ghost"
							disabled={start + 4 >= items.length}
							onClick={() => setPage(start / 4 + 1)}
						>
							Next connections
						</button>
					) : null}
				</div>
			</section>
		);
	}
	return (
		<section className="preview-section">
			<h4>
				{members
					? "Objects"
					: scope.type === "collection"
						? "Classes"
						: "Connections"}
			</h4>
			{query.isPending ? (
				<p role="status">Loading…</p>
			) : query.isError ? (
				<p role="alert">
					{query.error.message}{" "}
					<button type="button" onClick={() => void query.refetch()}>
						Retry
					</button>
				</p>
			) : (
				<>
					{query.data.items.length ? (
						query.data.items.map((step) => (
							<Connection
								key={destination(step.resource)}
								step={step}
								follow={follow}
							/>
						))
					) : (
						<p className="muted">None visible.</p>
					)}
					{query.data.partial ? (
						<p className="muted">
							Showing the first {query.data.items.length}. Open this resource
							for more.
						</p>
					) : null}
				</>
			)}
		</section>
	);
}

function ResourceMark({ type }: { type: Resource["type"] }) {
	return (
		<span className="resource-mark" data-kind={type} aria-hidden="true">
			<span />
			<span />
			<span />
		</span>
	);
}

function PreviewPropertyValue({
	item,
	entry,
	readOnly,
}: {
	item: HubuumObject;
	entry: ObjectPropertyEntry;
	readOnly: boolean;
}) {
	const current = getObjectDataValue(item.data, entry.segments);
	if (!current.found) return <span className="preview-missing">Missing</span>;
	if (readOnly || entry.kind !== "primitive") return entry.value;
	return (
		<FieldValue
			item={item}
			field={{
				label: entry.label,
				path: entry.segments.map((part) =>
					typeof part === "number" ? `[${part}]` : part,
				),
				value: current.value,
			}}
		>
			{entry.value}
		</FieldValue>
	);
}

function PreviewProperties({
	id,
	item,
	readOnly,
	onlyUnusual,
}: {
	id: string;
	item: HubuumObject;
	readOnly: boolean;
	onlyUnusual: boolean;
}) {
	const properties = useMemo(
		() => flattenObjectPropertyEntries(item.data),
		[item.data],
	);
	const sample = useQuery({
		queryKey: ["preview-sample", item.hubuum_class_id],
		queryFn: () => fetchClassObjectSamples(item.hubuum_class_id),
		enabled: onlyUnusual && !readOnly,
		staleTime: 30_000,
		retry: false,
	});
	const result = useMemo(
		() =>
			sample.data && onlyUnusual ? unusualFields(item, sample.data) : null,
		[item, onlyUnusual, sample.data],
	);
	const filtered = result?.peers ? result : null;
	const visibleIds =
		filtered && new Set(filtered.entries.map((entry) => entry.id));
	// Keep the original rows keyed in place. Missing properties appear only in comparison mode.
	const entries = filtered
		? [
				...properties.entries,
				...filtered.entries.filter(
					(entry) => !getObjectDataValue(item.data, entry.segments).found,
				),
			]
		: properties.entries;
	return (
		<section className="preview-section" id={id} aria-label="Object properties">
			<div className="preview-properties-heading">
				<h4>Properties</h4>
				<span className="preview-property-count">
					{filtered?.entries.length ?? properties.entries.length}
				</span>
			</div>
			{onlyUnusual ? (
				<p className="preview-comparison-note" role="status">
					{sample.isError && !result
						? "Class sample unavailable. Showing all properties."
						: !result
							? "Comparing properties…"
							: !result.peers
								? "No other objects to compare. Showing all properties."
								: `${result.entries.length ? "Compared" : "No unusual properties compared"} with ${result.peers} other ${result.peers === 1 ? "object" : "objects"} in this class.`}
				</p>
			) : null}
			<div className="preview-property-groups">
				{groupPropertyEntries(entries).map((group) => {
					const hidden =
						!!visibleIds &&
						!group.fields.some(({ entry }) => visibleIds.has(entry.id));
					return (
						<div
							className="preview-property-group"
							key={group.id}
							inert={hidden}
						>
							{group.path ? (
								<div className="preview-property-path">{group.path}</div>
							) : null}
							<dl
								className="preview-properties"
								aria-label={group.path || undefined}
							>
								{group.fields.map(({ entry, name }) => {
									const hideRow =
										!hidden && !!visibleIds && !visibleIds.has(entry.id);
									return (
										<div key={entry.id} inert={hideRow}>
											<dt title={entry.label}>{name}</dt>
											<dd>
												<PreviewPropertyValue
													item={item}
													entry={entry}
													readOnly={readOnly}
												/>
											</dd>
										</div>
									);
								})}
							</dl>
						</div>
					);
				})}
			</div>
			{properties.truncated || filtered?.truncated ? (
				<p>Large or deep properties are summarized.</p>
			) : null}
		</section>
	);
}

function ResourceBody({
	scope,
	at,
	follow,
	presentation,
}: {
	scope: Resource;
	at?: string;
	follow: (step: Step) => void;
	presentation: InventoryLayout | "modal";
}) {
	const query = useResource(scope, at);
	const [compare, setCompare] = useState(false);
	const [onlyUnusual, setOnlyUnusual] = useState(false);
	const [raw, setRaw] = useState(false);
	const map = presentation === "trail" && !at;
	const propertiesId = useId();
	const live = useResource(scope, undefined, !!at && compare);
	if (query.isError)
		return (
			<p role="alert">
				{at
					? "Retained history is unavailable for this resource at this time. "
					: ""}
				{query.error.message}{" "}
				<button type="button" onClick={() => void query.refetch()}>
					Retry
				</button>
			</p>
		);
	const item = query.data;
	if (!item) return <p role="status">Loading {scope.type}…</p>;
	return (
		<>
			{map && <Connections scope={scope} follow={follow} center={item.name} />}
			<header className="preview-metadata">
				<span>
					{scope.type} #{item.id} · Revision {item.revision}
				</span>
				{"hubuum_class_id" in item ? (
					<Connection
						context="Class"
						step={{
							resource: { type: "class", classId: item.hubuum_class_id },
						}}
						at={at}
						follow={follow}
					/>
				) : null}
				{"collection_id" in item ? (
					<Connection
						context="Collection"
						step={{
							resource: {
								type: "collection",
								collectionId: item.collection_id,
							},
						}}
						at={at}
						follow={follow}
					/>
				) : item.parent_collection_id ? (
					<Connection
						context="Parent"
						step={{
							resource: {
								type: "collection",
								collectionId: item.parent_collection_id,
							},
						}}
						at={at}
						follow={follow}
					/>
				) : null}
			</header>
			<div className="preview-name">
				{presentation === "workbench" && <ResourceMark type={scope.type} />}
				<h2 aria-live="polite" title={item.name}>
					{item.name}
				</h2>
				{"data" in item && !at && !raw ? (
					<button
						type="button"
						role="switch"
						className="ghost preview-unusual"
						title="Show unique properties beyond the name and description, including missing fields"
						aria-controls={propertiesId}
						aria-checked={onlyUnusual}
						onClick={() => setOnlyUnusual(!onlyUnusual)}
					>
						What’s unusual?
						<span aria-hidden="true" />
					</button>
				) : null}
			</div>
			{item.description ? (
				<p className="preview-description">{item.description}</p>
			) : null}
			{at ? (
				<>
					<button
						type="button"
						className="ghost"
						aria-expanded={compare}
						onClick={() => setCompare(!compare)}
					>
						Compare with today
					</button>
					{compare ? (
						live.isError ? (
							<p role="alert">Live resource unavailable.</p>
						) : live.data ? (
							<HistoryComparison
								before={comparableFields(item)}
								after={comparableFields(live.data)}
								baselineLabel="At selected time"
								selectedLabel="Today"
								onlyChanges
							/>
						) : (
							<p>Loading live version…</p>
						)
					) : null}
				</>
			) : (
				<div className="investigation-actions">
					<button
						type="button"
						className="ghost"
						aria-pressed={raw}
						onClick={() => setRaw(!raw)}
					>
						{raw ? "Details" : "JSON"}
					</button>
					<Link className="link-chip" href={destination(scope)}>
						Open
					</Link>
					{scope.type !== "collection" ? (
						<>
							<Link className="link-chip" href={resourceHistoryHref(scope)}>
								History
							</Link>
							<Link className="link-chip" href={`${destination(scope)}/graph`}>
								Graph
							</Link>
						</>
					) : null}
					<PinButton
						key={destination(scope)}
						type={scope.type}
						id={item.id}
						name={item.name}
						collectionId={
							"collection_id" in item ? item.collection_id : undefined
						}
						classId={scope.type === "object" ? scope.classId : undefined}
					/>
				</div>
			)}
			{raw && !at ? (
				<pre className="inventory-json">
					{JSON.stringify(comparableFields(item), null, 2)}
				</pre>
			) : null}
			{!raw && "validate_schema" in item ? (
				<p>Schema validation {item.validate_schema ? "enabled" : "disabled"}</p>
			) : null}
			{!raw && "data" in item ? (
				<PreviewProperties
					id={propertiesId}
					item={item}
					readOnly={!!at}
					onlyUnusual={onlyUnusual}
				/>
			) : null}
			{at ? (
				scope.type !== "collection" &&
				"history_id" in item &&
				"collection_id" in item ? (
					<HistoricalResourceContext
						scope={scope}
						at={at}
						record={item}
						onFollow={(resource, name) => follow({ resource, name })}
					/>
				) : (
					<p>Historical collection membership is unavailable.</p>
				)
			) : (
				<>
					{!map && <Connections scope={scope} follow={follow} />}
					{scope.type === "class" ? (
						<Connections scope={scope} follow={follow} members />
					) : null}
				</>
			)}
		</>
	);
}

function localDate(instant: string) {
	const date = new Date(instant);
	return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
		.toISOString()
		.slice(0, 16);
}

export function ResourcePreview({
	investigation,
	update,
	close,
	presentation = "modal",
}: {
	investigation: Investigation;
	update: (next: Investigation) => void;
	close: () => void;
	presentation?: InventoryLayout | "modal";
}) {
	const narrow = useSheetViewport();
	const modal =
		presentation === "modal" || (narrow && presentation === "workbench");
	const { trail, at, rows, index } = investigation;
	const current = trail[trail.length - 1];
	const scope = current.resource;
	const source = rows[index];
	const table =
		scope.type === "object" &&
		source?.resource.type === "object" &&
		source.resource.classId === scope.classId
			? source.table
			: null;
	const overlay = useRef<HTMLDivElement>(null);
	const panel = useRef<HTMLElement>(null);
	const nav = useRef<HTMLDivElement>(null);
	const drag = useRef<number | null>(null);
	const [time, setTime] = useState(() =>
		localDate(at ?? new Date().toISOString()),
	);
	const { view, save } = useWorkbenchView();
	const [sheetExpanded, setSheetExpanded] = useState(false);
	const dockable = presentation === "workbench" && !modal;
	const expanded = modal ? sheetExpanded : dockable && Boolean(view.expanded);
	const href = trailHref(trail, at);
	useDialogAccessibility({
		open: modal,
		dialogRef: panel,
		overlayRef: overlay,
		onClose: close,
		initialFocusSelector: ".preview-close",
	});
	useWorkbenchFocus(panel, close, modal ? "modal" : presentation);
	useEffect(() => {
		const dialog = panel.current;
		if (!dialog || !nav.current) return;
		// The navigation can wrap when following a trail or browsing history.
		const observer = new ResizeObserver(([entry]) => {
			dialog.style.setProperty(
				"--preview-nav-height",
				`${entry.borderBoxSize[0].blockSize}px`,
			);
		});
		observer.observe(nav.current, { box: "border-box" });
		return () => observer.disconnect();
	}, []);
	useEffect(() => {
		const keydown = (event: KeyboardEvent) => {
			if (
				event.ctrlKey ||
				event.metaKey ||
				event.altKey ||
				event.shiftKey ||
				event.defaultPrevented ||
				!(event.target instanceof HTMLElement) ||
				!panel.current?.contains(event.target) ||
				event.target.closest("input, select, textarea")
			)
				return;
			const delta =
				event.key === "ArrowDown" || event.key === "ArrowRight"
					? 1
					: event.key === "ArrowUp" || event.key === "ArrowLeft"
						? -1
						: 0;
			if (delta && rows[index + delta]) {
				event.preventDefault();
				move(index + delta);
			}
		};
		document.addEventListener("keydown", keydown);
		return () => document.removeEventListener("keydown", keydown);
	});
	function navigate(next: Investigation) {
		update(next);
		panel.current?.scrollTo(0, 0);
		panel.current
			?.querySelector<HTMLButtonElement>(".preview-close")
			?.focus({ preventScroll: true });
	}
	function move(i: number) {
		navigate({ ...investigation, trail: [rows[i]], index: i });
	}
	function follow(step: Step) {
		navigate({ ...investigation, trail: appendStep(trail, step) });
	}
	function jump(i: number) {
		navigate({ ...investigation, trail: trail.slice(0, i + 1) });
	}
	function changeTime(next?: string) {
		navigate({
			...investigation,
			at: next,
			trail: trail.map(({ resource }) => ({ resource })),
		});
	}
	const inspector = (
		<div
			className={
				modal ? "modal-overlay preview-overlay" : "inventory-inspector"
			}
			data-presentation={presentation}
			ref={overlay}
		>
			{modal ? (
				<button
					type="button"
					className="modal-backdrop"
					aria-label="Dismiss preview"
					tabIndex={-1}
					onClick={close}
				/>
			) : null}
			<section
				className="card preview-panel"
				data-historical={!!at}
				data-expanded={expanded}
				ref={panel}
				{...(presentation === "trail"
					? { role: "region" }
					: { role: "dialog", "aria-modal": modal })}
				aria-label="Resource preview"
				tabIndex={-1}
			>
				{modal ? (
					<button
						className="preview-grip ghost"
						type="button"
						aria-label="Resize preview"
						aria-pressed={expanded}
						onClick={(event) => {
							if (event.detail === 0) setSheetExpanded(!expanded);
						}}
						onPointerDown={(event) => {
							drag.current = event.clientY;
							event.currentTarget.setPointerCapture(event.pointerId);
						}}
						onPointerMove={(event) => {
							if (drag.current !== null && panel.current)
								panel.current.style.transform = `translateY(${Math.max(0, event.clientY - drag.current)}px)`;
						}}
						onPointerCancel={() => {
							drag.current = null;
							panel.current?.style.removeProperty("transform");
						}}
						onPointerUp={(event) => {
							const dy = event.clientY - (drag.current ?? event.clientY);
							drag.current = null;
							panel.current?.style.removeProperty("transform");
							if (dy > 110) close();
							else setSheetExpanded(Math.abs(dy) < 10 ? !expanded : dy < 0);
						}}
					>
						<span />
					</button>
				) : null}
				<div className="investigation-actions preview-nav" ref={nav}>
					{!modal && (
						<strong>{presentation === "trail" ? "Trail" : "Peek"}</strong>
					)}
					{trail.length > 1 ? (
						<button
							type="button"
							className="ghost"
							onClick={() => jump(trail.length - 2)}
						>
							← Back
						</button>
					) : null}
					{rows.length > 1 ? (
						<>
							<button
								type="button"
								className="ghost"
								aria-label="Previous resource"
								disabled={index <= 0}
								onClick={() => move(index - 1)}
							>
								↑
							</button>
							<small>
								{index + 1} / {rows.length}
							</small>
							<button
								type="button"
								className="ghost"
								aria-label="Next resource"
								disabled={index >= rows.length - 1}
								onClick={() => move(index + 1)}
							>
								↓
							</button>
						</>
					) : null}
					{at ? (
						<small className="preview-as-of">
							Read-only ·{" "}
							<time dateTime={at}>{new Date(at).toLocaleString()}</time>
						</small>
					) : null}
					{dockable && (
						<button
							type="button"
							className="ghost"
							aria-pressed={expanded}
							onClick={() => save({ expanded: !expanded })}
						>
							{expanded ? "Dock" : "Expand"}
						</button>
					)}
					<button
						className="ghost preview-close"
						type="button"
						aria-label="Close preview"
						onClick={close}
					>
						×
					</button>
				</div>
				{trail.length > 1 ? (
					<nav aria-label="Investigation trail" className="preview-trail">
						{trail.map((step, i) => (
							<button
								type="button"
								className="ghost"
								key={trailHref(trail.slice(0, i + 1))}
								aria-current={i === trail.length - 1 ? "step" : undefined}
								onClick={() => jump(i)}
							>
								{i ? "→ " : ""}
								{at
									? `${step.resource.type} #${resourceId(step.resource)}`
									: stepLabel(step)}
							</button>
						))}
					</nav>
				) : null}
				{at ? (
					<div className="preview-time">
						<small>Retained history may be incomplete.</small>
						<button type="button" onClick={() => changeTime()}>
							Return to live
						</button>
					</div>
				) : null}
				<details key={at ?? "live"} className="preview-tools">
					<summary>{at ? "Change time" : "Browse at a point in time"}</summary>
					<form
						className="investigation-actions"
						onSubmit={(event) => {
							event.preventDefault();
							changeTime(new Date(time).toISOString());
						}}
					>
						<label>
							Local time
							<input
								type="datetime-local"
								required
								max={localDate(new Date().toISOString())}
								value={time}
								onChange={(event) => setTime(event.target.value)}
							/>
						</label>
						<button type="submit">View snapshot</button>
					</form>
				</details>
				<LoadedObjects.Provider value={table ?? null}>
					<ResourceBody
						key={destination(scope) + at}
						scope={scope}
						presentation={presentation}
						at={at}
						follow={follow}
					/>
				</LoadedObjects.Provider>
				<div className="investigation-actions preview-footer">
					<SaveInvestigation kind="trail" href={href} />
					<CopyLink href={href} />
				</div>
			</section>
		</div>
	);
	return (
		<>
			{inspector}
			{dockable && !expanded && (
				<WorkbenchDivider
					pane="inspector"
					label="Resize preview"
					rightRem={21}
				/>
			)}
		</>
	);
}

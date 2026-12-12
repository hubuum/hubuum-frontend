"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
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
	resourceId,
	type Resource,
	type Step,
	trailHref,
} from "@/lib/investigation";
import { getObjectDataValue } from "@/lib/object-data-editing";
import { flattenObjectPropertyEntries } from "@/lib/object-property-entries";
import { resourceHistoryHref } from "@/lib/resource-history";
import { useDialogAccessibility } from "@/lib/use-dialog-accessibility";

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
}: {
	step: Step;
	at?: string;
	follow: (step: Step) => void;
}) {
	const query = useResource(step.resource, at, !step.name);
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
}: {
	scope: Resource;
	follow: (step: Step) => void;
	members?: boolean;
}) {
	const query = useQuery({
		queryKey: ["connections", scope, members],
		queryFn: ({ signal }) =>
			members && scope.type === "class"
				? classMembers(scope.classId)
				: neighbors(scope, signal),
		retry: false,
		gcTime: 0,
	});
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

function Unusual({ item }: { item: HubuumObject }) {
	const [open, setOpen] = useState(false);
	const query = useQuery({
		queryKey: ["preview-sample", item.hubuum_class_id],
		queryFn: () => fetchClassObjectSamples(item.hubuum_class_id),
		enabled: open,
		retry: false,
	});
	const result = query.data && open ? unusualFields(item, query.data) : null;
	return (
		<details onToggle={(event) => setOpen(event.currentTarget.open)}>
			<summary>What’s unusual?</summary>
			{query.isError ? (
				<p role="alert">Class sample unavailable.</p>
			) : result ? (
				result.peers ? (
					<>
						<p>
							Values unique among {result.peers} other accessible objects
							sampled from this class, including missing fields.
						</p>
						{result.rows.length ? (
							<ul>
								{result.rows.map((row) => (
									<li key={row.id}>
										{row.label} · {JSON.stringify(row.values[0]) ?? "Missing"}
									</li>
								))}
							</ul>
						) : (
							<p>No unique values found.</p>
						)}
						{result.truncated ? (
							<p>Some deep or large fields were summarized.</p>
						) : null}
					</>
				) : (
					<p>No other objects available.</p>
				)
			) : (
				<p>Loading sample…</p>
			)}
		</details>
	);
}

function ResourceBody({
	scope,
	at,
	follow,
}: {
	scope: Resource;
	at?: string;
	follow: (step: Step) => void;
}) {
	const query = useResource(scope, at);
	const [compare, setCompare] = useState(false);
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
	const properties =
		"data" in item ? flattenObjectPropertyEntries(item.data) : null;
	return (
		<>
			<header className="preview-title">
				<small>
					{scope.type} #{item.id} · Revision {item.revision}
				</small>
				<h2 aria-live="polite">{item.name}</h2>
				{item.description ? <p>{item.description}</p> : null}
			</header>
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
			<section className="preview-section">
				{"hubuum_class_id" in item ? (
					<Connection
						step={{
							resource: { type: "class", classId: item.hubuum_class_id },
						}}
						at={at}
						follow={follow}
					/>
				) : null}
				{"collection_id" in item ? (
					<Connection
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
				{"validate_schema" in item ? (
					<p>
						Schema validation {item.validate_schema ? "enabled" : "disabled"}
					</p>
				) : null}
				{"data" in item && properties ? (
					<>
						<h4>Properties</h4>
						<dl className="preview-properties">
							{properties.entries.map((entry) => (
								<div key={entry.id}>
									<dt>{entry.label}</dt>
									<dd>
										{at || entry.kind !== "primitive" ? (
											entry.value
										) : (
											<FieldValue
												item={item}
												field={{
													label: entry.label,
													path: entry.segments.map((part) =>
														typeof part === "number" ? `[${part}]` : part,
													),
													value: getObjectDataValue(item.data, entry.segments)
														.value,
												}}
											>
												{entry.value}
											</FieldValue>
										)}
									</dd>
								</div>
							))}
						</dl>
						{properties.truncated ? (
							<p>Large or deep properties are summarized.</p>
						) : null}
						{!at ? <Unusual item={item} /> : null}
					</>
				) : null}
			</section>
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
					<Connections scope={scope} follow={follow} />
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
}: {
	investigation: Investigation;
	update: (next: Investigation) => void;
	close: () => void;
}) {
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
	const drag = useRef<number | null>(null);
	const [time, setTime] = useState(() =>
		localDate(at ?? new Date().toISOString()),
	);
	const [expanded, setExpanded] = useState(false);
	const href = trailHref(trail, at);
	useDialogAccessibility({
		open: true,
		dialogRef: panel,
		overlayRef: overlay,
		onClose: close,
		initialFocusSelector: ".preview-close",
	});
	useEffect(() => {
		const keydown = (event: KeyboardEvent) => {
			if (
				event.ctrlKey ||
				event.metaKey ||
				event.altKey ||
				event.shiftKey ||
				event.defaultPrevented ||
				!(event.target instanceof HTMLElement) ||
				event.target.closest("[role=dialog]") !== panel.current ||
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
	return (
		<div className="modal-overlay preview-overlay" ref={overlay}>
			<button
				type="button"
				className="modal-backdrop"
				aria-label="Dismiss preview"
				tabIndex={-1}
				onClick={close}
			/>
			<section
				className="card preview-panel"
				data-historical={!!at}
				data-expanded={expanded}
				ref={panel}
				role="dialog"
				aria-modal="true"
				aria-label="Resource preview"
				tabIndex={-1}
			>
				<button
					className="preview-grip ghost"
					type="button"
					aria-label="Resize preview"
					aria-pressed={expanded}
					onClick={(event) => {
						if (event.detail === 0) setExpanded(!expanded);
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
						else setExpanded(Math.abs(dy) < 10 ? !expanded : dy < 0);
					}}
				>
					<span />
				</button>
				<div className="investigation-actions preview-nav">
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
}

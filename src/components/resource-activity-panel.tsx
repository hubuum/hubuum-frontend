"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useMemo, useState } from "react";
import { AuditMatchControl } from "@/components/audit-match-control";
import { EventDetailsModal } from "@/components/event-details-modal";
import { HistoryDetailsModal } from "@/components/history-details-modal";
import { JsonViewer } from "@/components/json-viewer";
import { TableExportMenu } from "@/components/table-export-menu";
import {
	type EventRecord,
	fetchResourceEventsPage,
	fetchResourceHistoryAsOf,
	fetchResourceHistoryPage,
	type HistoryRecord,
	type ResourceEventScope,
} from "@/lib/api/events";
import { formatEventActor, formatEventInitiator } from "@/lib/event-provenance";
import { namedHistoryHref, resourceHistoryHref } from "@/lib/resource-history";
import type { TableExportView } from "@/lib/table-export";
import { updateViewQuery } from "@/lib/view-query";

type ResourceActivityPanelProps = {
	scope: ResourceEventScope;
	title: string;
	resourceName: string;
};

function formatTimestamp(value: string | null | undefined): string {
	if (!value) {
		return "n/a";
	}

	try {
		return new Intl.DateTimeFormat(undefined, {
			dateStyle: "medium",
			timeStyle: "short",
		}).format(new Date(value));
	} catch {
		return value;
	}
}

function formatHistoryActor(record: HistoryRecord): string {
	if (record.provenance) {
		return formatEventActor(record);
	}
	if (record.actor_username) {
		return record.actor_id == null
			? record.actor_username
			: `${record.actor_username} (#${record.actor_id})`;
	}

	return record.actor_id == null ? "n/a" : `Actor #${record.actor_id}`;
}

function scopeKey(scope: ResourceEventScope): string {
	if (scope.type === "collection") {
		return `collection:${scope.collectionId}`;
	}

	if (scope.type === "class") {
		return `class:${scope.classId}`;
	}

	return `object:${scope.classId}:${scope.objectId}`;
}

function normalizeAsOfInput(value: string): string {
	const trimmed = value.trim();
	if (!trimmed) {
		return "";
	}

	if (trimmed.includes("T") && !/[zZ]|[+-]\d\d:\d\d$/.test(trimmed)) {
		const parsed = new Date(trimmed);
		return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
	}

	return trimmed;
}

function getSnapshotValue(record: HistoryRecord): unknown {
	return {
		...record,
		actor_id: record.actor_id ?? null,
		actor_username: record.actor_username ?? null,
		valid_to: record.valid_to ?? null,
	};
}

function ActivityActions<Row>({
	view,
	cursor,
	nextCursor,
	onPage,
	busy,
}: {
	view: TableExportView<Row>;
	cursor: string;
	nextCursor?: string | null;
	onPage: (cursor: string) => void;
	busy: boolean;
}) {
	if (!view.rows.length && !cursor && !nextCursor) return null;

	return (
		<div className="activity-actions">
			{view.rows.length > 0 ? (
				<TableExportMenu view={view} disabled={busy} compact />
			) : null}
			{cursor || nextCursor ? (
				<>
					<button
						type="button"
						className="ghost"
						disabled={!cursor || busy}
						onClick={() => onPage("")}
					>
						First page
					</button>
					<button
						type="button"
						className="ghost"
						disabled={!nextCursor || busy}
						onClick={() => onPage(nextCursor ?? "")}
					>
						Next page
					</button>
				</>
			) : null}
		</div>
	);
}

export function ResourceActivityPanel({
	scope,
	title,
	resourceName,
}: ResourceActivityPanelProps) {
	const router = useRouter();
	function openHistory(record: HistoryRecord) {
		if (scope.type === "collection") setSelectedHistory(record);
		else
			router.push(
				resourceHistoryHref(scope, record.valid_from, record.history_id),
			);
	}
	const stableScopeKey = useMemo(() => scopeKey(scope), [scope]);
	const search = useSearchParams();
	const eventMatch = search.get("auditMatch") === "name" ? "name" : "id";
	const eventName = search.get("auditName") ?? resourceName;
	const eventCursor = search.get("auditCursor") ?? "";
	const includeRelations =
		scope.type !== "collection" &&
		eventMatch !== "name" &&
		search.get("auditRelations") === "true";
	function setEventCursor(cursor: string) {
		updateViewQuery({ auditCursor: cursor || null }, "push");
	}
	const [historyCursor, setHistoryCursor] = useState("");
	const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null);
	const [selectedHistory, setSelectedHistory] = useState<HistoryRecord | null>(
		null,
	);
	const [asOfInput, setAsOfInput] = useState("");
	const [asOfTimestamp, setAsOfTimestamp] = useState("");

	const eventsQuery = useQuery({
		queryKey: [
			"resource-events",
			stableScopeKey,
			eventMatch,
			eventName,
			eventCursor,
			includeRelations,
		],
		queryFn: () =>
			fetchResourceEventsPage(scope, {
				entity_name: eventMatch === "name" ? eventName : undefined,
				...(includeRelations ? { include_relations: true } : {}),
				cursor: eventCursor || undefined,
				limit: 20,
				sort: "-occurred_at,-id",
			}),
	});

	const historyQuery = useQuery({
		queryKey: ["resource-history", stableScopeKey, historyCursor],
		queryFn: () =>
			fetchResourceHistoryPage(scope, {
				cursor: historyCursor || undefined,
				limit: 20,
				sort: "-history_id",
			}),
	});

	const snapshotQuery = useQuery({
		queryKey: ["resource-history-as-of", stableScopeKey, asOfTimestamp],
		queryFn: () => fetchResourceHistoryAsOf(scope, asOfTimestamp),
		enabled: Boolean(asOfTimestamp),
		retry: false,
	});

	function onAsOfSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const normalized = normalizeAsOfInput(asOfInput);
		if (!normalized) {
			return;
		}
		if (scope.type !== "collection") {
			router.push(resourceHistoryHref(scope, normalized));
			return;
		}

		setAsOfTimestamp(normalized);
	}

	const events = eventsQuery.data?.items ?? [];
	const selectedEventIndex = selectedEvent
		? events.findIndex((event) => event.id === selectedEvent.id)
		: -1;
	const eventExportView = {
		id: `${stableScopeKey}-audit-events-${eventMatch}`,
		fileName: `${stableScopeKey}-audit-events`,
		sheetName: "Audit events",
		columns: [
			{
				key: "entity",
				label: "Recorded entity",
				getValue: (event: EventRecord) =>
					`${event.entity_name ?? ""} · ${event.entity_type} #${event.entity_id ?? "n/a"}`,
			},
			{
				key: "time",
				label: "Time",
				getValue: (event: EventRecord) => formatTimestamp(event.occurred_at),
			},
			{
				key: "action",
				label: "Action",
				getValue: (event: EventRecord) =>
					`${event.entity_type}.${event.action}`,
			},
			{
				key: "actor",
				label: "Actor",
				getValue: (event: EventRecord) => formatEventActor(event),
			},
			{
				key: "initiator",
				label: "Initiator",
				getValue: (event: EventRecord) => formatEventInitiator(event),
			},
			{
				key: "summary",
				label: "Summary",
				getValue: (event: EventRecord) => event.summary,
			},
			{
				key: "event_id",
				label: "Event ID",
				getValue: (event: EventRecord) => event.event_id,
			},
		],
		rows: events,
	};
	const history = historyQuery.data?.items ?? [];
	const selectedHistoryIndex = selectedHistory
		? history.findIndex(
				(record) => record.history_id === selectedHistory.history_id,
			)
		: -1;
	const historyExportView = {
		id: `${stableScopeKey}-version-history`,
		fileName: `${stableScopeKey}-version-history`,
		sheetName: "Version history",
		columns: [
			{
				key: "version",
				label: "Version",
				getValue: (record: HistoryRecord) => `#${record.history_id}`,
			},
			{
				key: "operation",
				label: "Operation",
				getValue: (record: HistoryRecord) => record.op,
			},
			{
				key: "valid_from",
				label: "Valid from",
				getValue: (record: HistoryRecord) => formatTimestamp(record.valid_from),
			},
			{
				key: "valid_to",
				label: "Valid to",
				getValue: (record: HistoryRecord) => formatTimestamp(record.valid_to),
			},
			{
				key: "actor",
				label: "Actor",
				getValue: (record: HistoryRecord) => formatHistoryActor(record),
			},
			{
				key: "initiator",
				label: "Initiator",
				getValue: (record: HistoryRecord) => formatEventInitiator(record),
			},
			{
				key: "name",
				label: "Name",
				getValue: (record: HistoryRecord) => record.name,
			},
		],
		rows: history,
	};

	return (
		<section className="stack detail-content-section" id="resource-activity">
			<EventDetailsModal
				event={selectedEvent}
				historyScope={scope.type === "collection" ? undefined : scope}
				onClose={() => setSelectedEvent(null)}
				navigation={
					selectedEventIndex >= 0
						? {
								current: selectedEventIndex + 1,
								itemLabel: "audit event",
								onPrevious:
									selectedEventIndex > 0
										? () => setSelectedEvent(events[selectedEventIndex - 1])
										: undefined,
								onNext:
									selectedEventIndex < events.length - 1
										? () => setSelectedEvent(events[selectedEventIndex + 1])
										: undefined,
								total: events.length,
							}
						: undefined
				}
			/>
			<HistoryDetailsModal
				record={selectedHistory}
				onClose={() => setSelectedHistory(null)}
				navigation={
					selectedHistoryIndex >= 0
						? {
								current: selectedHistoryIndex + 1,
								itemLabel: "history version",
								onPrevious:
									selectedHistoryIndex > 0
										? () =>
												setSelectedHistory(history[selectedHistoryIndex - 1])
										: undefined,
								onNext:
									selectedHistoryIndex < history.length - 1
										? () =>
												setSelectedHistory(history[selectedHistoryIndex + 1])
										: undefined,
								total: history.length,
							}
						: undefined
				}
			/>
			<header className="detail-section-heading">
				<h2>{title}</h2>
			</header>

			<article className="card stack panel-card activity-card">
				<section className="stack" aria-labelledby="audit-events-heading">
					<header className="activity-toolbar">
						<div className="activity-heading">
							<h3 id="audit-events-heading">Recent audit events</h3>
							{eventsQuery.data?.totalCount != null && events.length > 0 ? (
								<span className="activity-count">
									{eventsQuery.data.totalCount}
									<span className="sr-only"> visible matching events</span>
								</span>
							) : null}
						</div>
						<div className="activity-filters">
							<AuditMatchControl
								mode={eventMatch}
								nameDisabled={!resourceName}
								onChange={(mode) => {
									setSelectedEvent(null);
									updateViewQuery(
										{
											auditMatch: mode === "name" ? mode : null,
											auditName: mode === "name" ? eventName : null,
											auditCursor: null,
										},
										"push",
									);
								}}
							/>
							{scope.type !== "collection" ? (
								<label className="control-check">
									<input
										type="checkbox"
										disabled={eventMatch === "name"}
										checked={includeRelations}
										onChange={(event) =>
											updateViewQuery(
												{
													auditRelations: event.target.checked ? "true" : null,
													auditCursor: null,
												},
												"push",
											)
										}
									/>
									<span>Include direct relation activity</span>
								</label>
							) : null}
						</div>
						<ActivityActions
							view={eventExportView}
							cursor={eventCursor}
							nextCursor={eventsQuery.data?.nextCursor}
							onPage={setEventCursor}
							busy={eventsQuery.isFetching}
						/>
					</header>
					{eventMatch === "name" ? (
						<p className="muted">
							Events recorded as “{eventName}” across IDs and all visible
							collections. Includes deleted and recreated entities; events under
							other names are excluded.
						</p>
					) : null}
					{eventsQuery.isLoading ? (
						<div className="muted">Loading audit events...</div>
					) : null}
					{eventsQuery.isError ? (
						<div className="error-banner">
							Failed to load audit events.{" "}
							{eventsQuery.error instanceof Error
								? eventsQuery.error.message
								: "Unknown error"}
						</div>
					) : null}
					{!eventsQuery.isLoading &&
					!eventsQuery.isError &&
					(eventsQuery.data?.items.length ?? 0) === 0 ? (
						<div className="empty-state">No audit events are visible.</div>
					) : null}
					{eventsQuery.data?.items.length ? (
						<div className="table-wrap">
							<table>
								<thead>
									<tr>
										<th>Time</th>
										<th>Recorded entity</th>
										<th>Action</th>
										<th>Actor</th>
										<th>Initiator</th>
										<th>Summary</th>
										<th>Event ID</th>
									</tr>
								</thead>
								<tbody>
									{events.map((event) => (
										<tr
											key={event.id}
											className="activity-detail-row"
											tabIndex={0}
											onClick={() => setSelectedEvent(event)}
											onKeyDown={(keyboardEvent) => {
												if (
													keyboardEvent.key === "Enter" ||
													keyboardEvent.key === " "
												) {
													keyboardEvent.preventDefault();
													setSelectedEvent(event);
												}
											}}
											aria-label={`View details for audit event ${event.event_id}`}
										>
											<td>{formatTimestamp(event.occurred_at)}</td>
											<td>
												{event.entity_name ?? "Unnamed"} · {event.entity_type} #
												{event.entity_id ?? "n/a"}
											</td>
											<td>
												{event.entity_type}.{event.action}
											</td>
											<td>{formatEventActor(event)}</td>
											<td>{formatEventInitiator(event)}</td>
											<td>{event.summary}</td>
											<td>{event.event_id}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					) : null}
				</section>

				<section className="stack" aria-labelledby="version-history-heading">
					<header className="activity-toolbar">
						<div className="activity-heading">
							<h3 id="version-history-heading">Version history</h3>
							{scope.type !== "collection" ? (
								<Link
									className="link-chip"
									href={
										eventMatch === "name"
											? namedHistoryHref(scope, eventName)
											: resourceHistoryHref(scope)
									}
								>
									Browse history
								</Link>
							) : null}
						</div>
						<ActivityActions
							view={historyExportView}
							cursor={historyCursor}
							nextCursor={historyQuery.data?.nextCursor}
							onPage={setHistoryCursor}
							busy={historyQuery.isFetching}
						/>
					</header>

					{historyQuery.isLoading ? (
						<div className="muted">Loading version history...</div>
					) : null}
					{historyQuery.isError ? (
						<div className="error-banner">
							Failed to load version history.{" "}
							{historyQuery.error instanceof Error
								? historyQuery.error.message
								: "Unknown error"}
						</div>
					) : null}
					{!historyQuery.isLoading &&
					!historyQuery.isError &&
					(historyQuery.data?.items.length ?? 0) === 0 ? (
						<div className="empty-state">No history rows are visible.</div>
					) : null}
					{historyQuery.data?.items.length ? (
						<div className="table-wrap">
							<table>
								<thead>
									<tr>
										<th>Version</th>
										<th>Operation</th>
										<th>Valid from</th>
										<th>Valid to</th>
										<th>Actor</th>
										<th>Initiator</th>
										<th>Name</th>
									</tr>
								</thead>
								<tbody>
									{history.map((record) => (
										<tr
											key={record.history_id}
											className="activity-detail-row"
											tabIndex={0}
											onClick={() => openHistory(record)}
											onKeyDown={(keyboardEvent) => {
												if (
													keyboardEvent.key === "Enter" ||
													keyboardEvent.key === " "
												) {
													keyboardEvent.preventDefault();
													openHistory(record);
												}
											}}
											aria-label={`View details for history version ${record.history_id}`}
										>
											<td>#{record.history_id}</td>
											<td>{record.op}</td>
											<td>{formatTimestamp(record.valid_from)}</td>
											<td>{formatTimestamp(record.valid_to)}</td>
											<td>{formatHistoryActor(record)}</td>
											<td>{formatEventInitiator(record)}</td>
											<td>{record.name}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
					) : null}
				</section>

				<section className="stack">
					<form className="activity-snapshot" onSubmit={onAsOfSubmit}>
						<label htmlFor="activity-snapshot-time">Snapshot as of</label>
						<input
							id="activity-snapshot-time"
							type="datetime-local"
							value={asOfInput}
							onChange={(event) => setAsOfInput(event.target.value)}
						/>
						<button type="submit" disabled={!asOfInput.trim()}>
							Load snapshot
						</button>
					</form>

					{snapshotQuery.isFetching ? (
						<div className="muted">Loading historical snapshot...</div>
					) : null}
					{snapshotQuery.isError ? (
						<div className="error-banner">
							Failed to load snapshot.{" "}
							{snapshotQuery.error instanceof Error
								? snapshotQuery.error.message
								: "Unknown error"}
						</div>
					) : null}
					{snapshotQuery.data ? (
						<div className="stack">
							<div className="task-details-grid">
								<div>
									<strong>Version</strong>
									<p className="muted">#{snapshotQuery.data.history_id}</p>
								</div>
								<div>
									<strong>Operation</strong>
									<p className="muted">{snapshotQuery.data.op}</p>
								</div>
								<div>
									<strong>Valid from</strong>
									<p className="muted">
										{formatTimestamp(snapshotQuery.data.valid_from)}
									</p>
								</div>
								<div>
									<strong>Actor</strong>
									<p className="muted">
										{formatHistoryActor(snapshotQuery.data)}
									</p>
								</div>
								<div>
									<strong>Initiator</strong>
									<p className="muted">
										{formatEventInitiator(snapshotQuery.data)}
									</p>
								</div>
							</div>
							<JsonViewer value={getSnapshotValue(snapshotQuery.data)} />
						</div>
					) : null}
				</section>
			</article>
		</section>
	);
}

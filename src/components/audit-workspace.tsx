"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import {
	FormEvent,
	type ReactNode,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from "react";
import { useWorkbenchView } from "@/lib/use-workbench";
import { WorkflowDesk } from "@/components/workbench-panel";
import { DirectoryIdField } from "@/components/directory-id-field";
import { AuditMatchControl } from "@/components/audit-match-control";
import { EventDetailsModal } from "@/components/event-details-modal";
import { TableExportMenu } from "@/components/table-export-menu";
import {
	fetchAuditActorDirectory,
	fetchAuditInitiatorDirectory,
} from "@/lib/api/audit-actors";
import { fetchAuditEntityDirectory } from "@/lib/api/audit-entities";
import {
	type EventRecord,
	fetchAuditCollections,
	fetchEventsPage,
} from "@/lib/api/events";
import type { Collection } from "@/lib/api/generated/models";
import { isAuditActorDirectoryKind } from "@/lib/audit-actor-options";
import { isAuditEntityDirectoryKind } from "@/lib/audit-entity-options";
import {
	type AuditDrilldownDimension,
	type AuditFilterDraft,
	type AuditFilterField,
	buildAuditEventFilters,
	canIncludeAuditRelations,
	clearAuditFilter,
	EMPTY_AUDIT_FILTER_DRAFT,
	getAuditDrilldownDraft,
	parseAuditFilterParams,
} from "@/lib/audit-filters";
import {
	buildCollectionHierarchy,
	formatCollectionOption,
} from "@/lib/collection-hierarchy";
import {
	EVENT_ACTIONS,
	EVENT_ACTOR_KINDS,
	EVENT_ENTITY_TYPES,
} from "@/lib/event-options";
import {
	formatEventActor,
	formatEventInitiator,
	getProvenanceTaskId,
} from "@/lib/event-provenance";
import { formatDirectoryIdentity } from "@/lib/identity-scopes";
import type { TableExportColumn, TableExportView } from "@/lib/table-export";
import { useDirectorySearch } from "@/lib/use-directory-search";
import { updateViewQuery } from "@/lib/view-query";

type ActiveAuditFilter = {
	field: AuditFilterField;
	label: string;
};

const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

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

function formatEntity(event: EventRecord): string {
	return `${event.entity_type}${
		event.entity_id == null ? "" : ` #${event.entity_id}`
	}${event.entity_name ? ` / ${event.entity_name}` : ""}`;
}

function formatEntityReference(event: EventRecord): string {
	const entityType = event.entity_type
		.replaceAll("_", " ")
		.replace(/^./, (character) => character.toUpperCase());
	return `${entityType}${event.entity_id == null ? "" : ` #${event.entity_id}`}`;
}

function formatCollection(
	collectionId: number | null | undefined,
	collectionsById: ReadonlyMap<number, Collection>,
): string {
	if (collectionId == null) {
		return "n/a";
	}

	const collection = collectionsById.get(collectionId);
	if (!collection) {
		return `Collection #${collectionId}`;
	}

	return formatCollectionOption(collection, collectionsById);
}

function getEventExportColumns(
	collectionsById: ReadonlyMap<number, Collection>,
): TableExportColumn<EventRecord>[] {
	return [
		{
			key: "time",
			label: "Time",
			getValue: (event) => formatTimestamp(event.occurred_at),
		},
		{
			key: "entity",
			label: "Entity",
			getValue: formatEntity,
		},
		{ key: "action", label: "Action", getValue: (event) => event.action },
		{
			key: "actor",
			label: "Actor",
			getValue: formatEventActor,
		},
		{
			key: "initiator",
			label: "Initiator",
			getValue: formatEventInitiator,
		},
		{
			key: "task",
			label: "Root task",
			getValue: (event) => getProvenanceTaskId(event),
		},
		{
			key: "collection",
			label: "Collection",
			getValue: (event) => {
				const collection =
					event.collection_id == null
						? undefined
						: collectionsById.get(event.collection_id);
				const label = formatCollection(event.collection_id, collectionsById);
				return collection?.description
					? `${label} — ${collection.description}`
					: label;
			},
		},
		{ key: "summary", label: "Summary", getValue: (event) => event.summary },
		{
			key: "correlation",
			label: "Correlation",
			getValue: (event) => event.correlation_id ?? "n/a",
		},
	];
}

function mergeEventOptions(
	knownOptions: readonly string[],
	observedOptions: readonly string[],
	selectedOptions: readonly string[],
): string[] {
	const known = new Set(knownOptions);
	const additions = Array.from(
		new Set(
			[...observedOptions, ...selectedOptions].map((value) => value.trim()),
		),
	)
		.filter((value) => value && !known.has(value))
		.sort((left, right) => left.localeCompare(right));
	return [...knownOptions, ...additions];
}

function getActiveAuditFilters(
	draft: AuditFilterDraft,
	collectionsById: ReadonlyMap<number, Collection>,
): ActiveAuditFilter[] {
	const filters: ActiveAuditFilter[] = [];
	if (draft.includeRelations === "true" && canIncludeAuditRelations(draft))
		filters.push({
			field: "includeRelations",
			label: "Include direct relation activity",
		});
	if (draft.entityType) {
		filters.push({
			field: "entityType",
			label: `Entity · ${draft.entityType}`,
		});
	}
	if (draft.entityMatch !== "name" && draft.entityId) {
		filters.push({ field: "entityId", label: `Entity ID · ${draft.entityId}` });
	}
	if (draft.entityMatch === "name" && draft.entityName) {
		filters.push({
			field: "entityName",
			label: `Recorded name · ${draft.entityName}`,
		});
	}
	if (draft.action) {
		filters.push({ field: "action", label: `Action · ${draft.action}` });
	}
	if (draft.actorKind) {
		filters.push({ field: "actorKind", label: `Actor · ${draft.actorKind}` });
	}
	if (draft.actorUserId) {
		filters.push({
			field: "actorUserId",
			label: `Actor ID · ${draft.actorUserId}`,
		});
	}
	if (draft.initiatorUserId) {
		filters.push({
			field: "initiatorUserId",
			label: `Initiator ID · ${draft.initiatorUserId}`,
		});
	}
	if (draft.collectionId) {
		const collectionId = Number.parseInt(draft.collectionId, 10);
		filters.push({
			field: "collectionId",
			label: `Collection · ${formatCollection(collectionId, collectionsById)}`,
		});
	}
	if (draft.occurredAfter) {
		filters.push({
			field: "occurredAfter",
			label: `After · ${draft.occurredAfter}`,
		});
	}
	if (draft.occurredBefore) {
		filters.push({
			field: "occurredBefore",
			label: `Before · ${draft.occurredBefore}`,
		});
	}
	return filters;
}

function DrilldownButton({
	ariaLabel,
	children,
	onDrilldown,
	title,
}: {
	ariaLabel: string;
	children: ReactNode;
	onDrilldown: () => void;
	title?: string;
}) {
	return (
		<button
			type="button"
			className="audit-drilldown-button"
			aria-label={ariaLabel}
			title={title ?? "Add this value to the active filters"}
			onClick={(event) => {
				event.stopPropagation();
				onDrilldown();
			}}
		>
			{children}
		</button>
	);
}

export function AuditWorkspace() {
	// Do not accept edits before hydration attaches the controlled input handlers.
	const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
	const searchParams = useSearchParams();
	const cursor = searchParams.get("cursor") ?? "";
	const appliedDraft = useMemo(
		() => parseAuditFilterParams(searchParams),
		[searchParams],
	);
	const { view, save } = useWorkbenchView();
	const showFilters = !view.filtersHidden;
	const [selectedId, setSelectedId] = useState<number | null>(null);
	const [draft, setDraft] = useState<AuditFilterDraft>(appliedDraft);
	const filters = useMemo(
		() => buildAuditEventFilters(appliedDraft),
		[appliedDraft],
	);

	const eventsQuery = useQuery({
		queryKey: ["events", "audit-workspace", filters, cursor],
		queryFn: () =>
			fetchEventsPage({
				...filters,
				cursor: cursor || undefined,
			}),
	});
	const collectionsQuery = useQuery({
		queryKey: ["collections", "audit-workspace"],
		queryFn: fetchAuditCollections,
	});
	const entityDirectoryKind = isAuditEntityDirectoryKind(draft.entityType)
		? draft.entityType
		: null;
	const actorDirectoryKind = isAuditActorDirectoryKind(draft.actorKind)
		? draft.actorKind
		: null;
	const entityDirectory = useDirectorySearch({
		queryKey: ["audit-entity-directory", entityDirectoryKind],
		queryFn: async (term) => {
			if (!entityDirectoryKind)
				throw new Error("Choose a searchable entity type first.");
			const { candidates, isPartial } = await fetchAuditEntityDirectory(
				entityDirectoryKind,
				term,
			);
			return { items: candidates, isPartial };
		},
		enabled:
			!!entityDirectoryKind && !draft.entityId && draft.entityMatch !== "name",
	});
	const actorDirectory = useDirectorySearch({
		queryKey: ["audit-actor-directory", actorDirectoryKind],
		queryFn: async (term) => {
			if (!actorDirectoryKind)
				throw new Error("Choose a searchable actor kind first.");
			const { candidates, isPartial } = await fetchAuditActorDirectory(
				actorDirectoryKind,
				term,
			);
			return { items: candidates, isPartial };
		},
		enabled: !!actorDirectoryKind && !draft.actorUserId,
	});
	const initiatorDirectory = useDirectorySearch({
		queryKey: ["audit-initiator-directory"],
		queryFn: async (term) => {
			const { candidates, isPartial, unavailableKinds } =
				await fetchAuditInitiatorDirectory(term);
			return {
				items: candidates,
				isPartial,
				unavailable: unavailableKinds.length
					? "Some principal types are unavailable."
					: null,
			};
		},
		enabled: !draft.initiatorUserId,
	});
	const { setSearch: setEntitySearch } = entityDirectory;
	const { setSearch: setActorSearch } = actorDirectory;
	const { setSearch: setInitiatorSearch } = initiatorDirectory;
	useEffect(() => {
		setDraft(appliedDraft);
		setSelectedId(null);
		if (!appliedDraft.entityId) setEntitySearch("");
		if (!appliedDraft.actorUserId) setActorSearch("");
		if (!appliedDraft.initiatorUserId) setInitiatorSearch("");
	}, [appliedDraft, setEntitySearch, setActorSearch, setInitiatorSearch]);
	const collectionHierarchy = useMemo(
		() => buildCollectionHierarchy(collectionsQuery.data ?? []),
		[collectionsQuery.data],
	);
	const collectionsById = collectionHierarchy.byId;
	const events = eventsQuery.data?.items ?? [];
	const entityTypeOptions = useMemo(
		() =>
			mergeEventOptions(
				EVENT_ENTITY_TYPES,
				events.map((event) => event.entity_type),
				[draft.entityType, appliedDraft.entityType],
			),
		[appliedDraft.entityType, draft.entityType, events],
	);
	const actionOptions = useMemo(
		() =>
			mergeEventOptions(
				EVENT_ACTIONS,
				events.map((event) => event.action),
				[draft.action, appliedDraft.action],
			),
		[appliedDraft.action, draft.action, events],
	);
	const actorKindOptions = useMemo(
		() =>
			mergeEventOptions(
				EVENT_ACTOR_KINDS,
				events.map(
					(event) => event.provenance.actor.kind?.trim() || event.actor_kind,
				),
				[draft.actorKind, appliedDraft.actorKind],
			),
		[appliedDraft.actorKind, draft.actorKind, events],
	);
	const activeFilters = useMemo(
		() => getActiveAuditFilters(appliedDraft, collectionsById),
		[appliedDraft, collectionsById],
	);
	const eventExportColumns = useMemo(
		() => getEventExportColumns(collectionsById),
		[collectionsById],
	);

	function patchDraft(field: AuditFilterField, value: string) {
		setDraft((current) => ({ ...current, [field]: value }));
	}

	function applyDraft(nextDraft: AuditFilterDraft) {
		setDraft(nextDraft);
		updateViewQuery(
			{
				...Object.fromEntries(
					Object.entries(nextDraft).map(([key, value]) => [key, value || null]),
				),
				cursor: null,
			},
			"push",
		);
	}

	function onFilterSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		applyDraft(draft);
	}

	function clearFilters() {
		setEntitySearch("");
		setActorSearch("");
		setInitiatorSearch("");
		applyDraft(EMPTY_AUDIT_FILTER_DRAFT);
	}

	function removeFilter(field: AuditFilterField) {
		if (field === "entityType" || field === "entityId") {
			setEntitySearch("");
		}
		if (field === "actorKind" || field === "actorUserId") {
			setActorSearch("");
		}
		if (field === "initiatorUserId") {
			setInitiatorSearch("");
		}
		applyDraft(clearAuditFilter(appliedDraft, field));
	}

	function drillInto(event: EventRecord, dimension: AuditDrilldownDimension) {
		const nextDraft = getAuditDrilldownDraft(appliedDraft, event, dimension);
		if (nextDraft) {
			setEntitySearch("");
			setActorSearch("");
			setInitiatorSearch("");
			setSelectedId(null);
			applyDraft(nextDraft);
		}
	}

	const eventExportView: TableExportView<EventRecord> = {
		id: "audit.events",
		fileName: "audit-events-view",
		sheetName: "Audit events",
		columns: eventExportColumns,
		rows: events,
	};
	const selectedEventIndex = events.findIndex(
		(event) => event.id === selectedId,
	);

	return (
		<WorkflowDesk
			className="audit-workspace"
			inspector={
				<EventDetailsModal
					dock
					event={events[selectedEventIndex] ?? null}
					onClose={() => setSelectedId(null)}
					navigation={
						selectedEventIndex >= 0
							? {
									current: selectedEventIndex + 1,
									itemLabel: "audit event",
									onPrevious:
										selectedEventIndex > 0
											? () => setSelectedId(events[selectedEventIndex - 1].id)
											: undefined,
									onNext:
										selectedEventIndex < events.length - 1
											? () => setSelectedId(events[selectedEventIndex + 1].id)
											: undefined,
									total: events.length,
								}
							: undefined
					}
				/>
			}
		>
			<article className="card stack panel-card audit-filter-card">
				<form
					className="audit-filter-form"
					data-collapsed={!showFilters}
					aria-label="Audit filters"
					aria-busy={!ready}
					onSubmit={onFilterSubmit}
				>
					<fieldset className="audit-filter-group" disabled={!ready}>
						<legend className="sr-only">Event filters</legend>
						<div className="workflow-bar">
							<h2>Event stream</h2>
							<button
								type="button"
								className="ghost"
								aria-expanded={showFilters}
								onClick={() => save({ filtersHidden: showFilters })}
							>
								{showFilters ? "Hide filters" : "Show filters"}
							</button>
							<AuditMatchControl
								mode={draft.entityMatch}
								onChange={(entityMatch) => {
									const candidate = entityDirectory.query.data?.items.find(
										(item) => String(item.id) === draft.entityId,
									);
									const event = events.find(
										(item) =>
											String(item.entity_id) === draft.entityId &&
											item.entity_type === draft.entityType,
									);
									setDraft((current) => ({
										...current,
										entityMatch,
										entityName:
											current.entityName ||
											candidate?.name ||
											event?.entity_name ||
											"",
									}));
								}}
							/>
						</div>
						<div className="audit-filter-fields">
							<label className="control-field">
								<span>Entity type</span>
								<select
									value={draft.entityType}
									onChange={(event) => {
										setEntitySearch("");
										patchDraft("entityType", event.target.value);
										patchDraft("entityId", "");
									}}
								>
									<option value="">Any entity type</option>
									{entityTypeOptions.map((entityType) => (
										<option key={entityType} value={entityType}>
											{entityType}
										</option>
									))}
								</select>
							</label>
							{draft.entityMatch === "name" ? (
								<label className="control-field">
									<span>Exact recorded name</span>
									<input
										required
										value={draft.entityName}
										onChange={(event) =>
											patchDraft("entityName", event.target.value)
										}
									/>
									<small className="muted">
										Includes deleted and recreated entities. Events recorded
										under other names are excluded.
									</small>
								</label>
							) : (
								<div className="control-field">
									<DirectoryIdField
										id="audit-entity-id"
										label="Entity"
										directory={entityDirectory}
										value={draft.entityId}
										idOnlyHint={
											entityDirectoryKind
												? undefined
												: "Choose a searchable entity type first."
										}
										nameOf={(item) => item.inputValue}
										detailOf={(item) => item.details.join(" · ")}
										onChange={(id) => patchDraft("entityId", id)}
									/>
								</div>
							)}
							<label className="control-field">
								<span>Action</span>
								<select
									value={draft.action}
									onChange={(event) => patchDraft("action", event.target.value)}
								>
									<option value="">Any action</option>
									{actionOptions.map((action) => (
										<option key={action} value={action}>
											{action}
										</option>
									))}
								</select>
							</label>
							<label className="control-field audit-collection-field">
								<span>Collection</span>
								<select
									value={draft.collectionId}
									disabled={collectionsQuery.isLoading}
									onChange={(event) =>
										patchDraft("collectionId", event.target.value)
									}
								>
									<option value="">
										{collectionsQuery.isLoading
											? "Loading collections…"
											: "All collections"}
									</option>
									{draft.collectionId &&
									!collectionsById.has(Number(draft.collectionId)) ? (
										<option value={draft.collectionId}>
											Collection #{draft.collectionId}
										</option>
									) : null}
									{collectionHierarchy.flatNodes.map(({ collection }) => (
										<option key={collection.id} value={collection.id}>
											{formatCollectionOption(collection, collectionsById)}
										</option>
									))}
								</select>
							</label>
						</div>
					</fieldset>

					<details className="workflow-more">
						<summary>Actor, time and relations</summary>
						<fieldset className="audit-filter-group" disabled={!ready}>
							<legend className="sr-only">Actor and time</legend>
							<div className="audit-filter-fields">
								<label className="control-field">
									<span>Actor kind</span>
									<select
										value={draft.actorKind}
										onChange={(event) => {
											setActorSearch("");
											patchDraft("actorKind", event.target.value);
											patchDraft("actorUserId", "");
										}}
									>
										<option value="">Any actor kind</option>
										{actorKindOptions.map((actorKind) => (
											<option key={actorKind} value={actorKind}>
												{actorKind}
											</option>
										))}
									</select>
								</label>
								<div className="control-field">
									<DirectoryIdField
										id="audit-actor-id"
										label="Actor"
										directory={actorDirectory}
										value={draft.actorUserId}
										nameOf={formatDirectoryIdentity}
										detailOf={(item) =>
											[
												item.kind === "user" ? "User" : "Service account",
												...item.details,
											].join(" · ")
										}
										placeholder="Username, scope/name or ID"
										idOnlyHint={
											actorDirectoryKind
												? undefined
												: "Choose User or Service account as the actor kind first."
										}
										onChange={(id) => patchDraft("actorUserId", id)}
									/>
								</div>
								<div className="control-field">
									<DirectoryIdField
										id="audit-initiator-id"
										label="Initiator"
										directory={initiatorDirectory}
										value={draft.initiatorUserId}
										nameOf={formatDirectoryIdentity}
										detailOf={(item) =>
											[
												item.kind === "user" ? "User" : "Service account",
												...item.details,
											].join(" · ")
										}
										placeholder="Username, scope/name or ID"
										onChange={(id) => patchDraft("initiatorUserId", id)}
									/>
								</div>
								<label className="control-field">
									<span>After</span>
									<input
										type="date"
										value={draft.occurredAfter}
										onChange={(event) =>
											patchDraft("occurredAfter", event.target.value)
										}
									/>
								</label>
								<label className="control-field">
									<span>Before</span>
									<input
										type="date"
										value={draft.occurredBefore}
										onChange={(event) =>
											patchDraft("occurredBefore", event.target.value)
										}
									/>
								</label>
							</div>
						</fieldset>

						<label className="control-check">
							<input
								type="checkbox"
								checked={
									draft.includeRelations === "true" &&
									canIncludeAuditRelations(draft)
								}
								disabled={!canIncludeAuditRelations(draft)}
								onChange={(event) =>
									patchDraft(
										"includeRelations",
										event.target.checked ? "true" : "",
									)
								}
							/>
							<span>Include direct relation activity</span>
						</label>
						<p className="muted">
							Relation activity is available when selecting a class or object by
							ID.
						</p>
					</details>
					<div className="audit-filter-actions">
						<button type="submit" disabled={!ready}>
							Apply filters
						</button>
						<button
							type="button"
							className="ghost"
							disabled={!ready}
							onClick={clearFilters}
						>
							Clear all
						</button>
					</div>
				</form>

				{collectionsQuery.isError ? (
					<div className="error-banner">
						Collection names could not be loaded. Event IDs remain available.
					</div>
				) : null}

				{activeFilters.length ? (
					<div className="audit-filter-chips" aria-live="polite">
						<strong>Active filters</strong>
						{activeFilters.map((filter) => (
							<button
								key={filter.field}
								type="button"
								className="audit-filter-chip"
								aria-label={`Remove ${filter.label} filter`}
								onClick={() => removeFilter(filter.field)}
							>
								<span>{filter.label}</span>
								<span aria-hidden="true">×</span>
							</button>
						))}
					</div>
				) : null}
			</article>

			<article className="card stack panel-card audit-results-card">
				<div className="panel-header audit-results-header">
					<div className="stack action-card-header">
						<h3>Events</h3>
						<p className="muted">
							{eventsQuery.data?.totalCount == null
								? "Newest visible audit events."
								: `${eventsQuery.data.totalCount} matching events.`}
							{eventsQuery.isFetching && !eventsQuery.isLoading
								? " Updating…"
								: ""}
						</p>
					</div>
					<div className="action-row">
						<TableExportMenu
							view={eventExportView}
							disabled={eventsQuery.isFetching}
							compact
						/>
						<button
							type="button"
							className="secondary"
							disabled={!cursor || eventsQuery.isFetching}
							onClick={() => updateViewQuery({ cursor: null }, "push")}
						>
							First page
						</button>
						<button
							type="button"
							className="secondary"
							disabled={!eventsQuery.data?.nextCursor || eventsQuery.isFetching}
							onClick={() =>
								updateViewQuery(
									{ cursor: eventsQuery.data?.nextCursor ?? null },
									"push",
								)
							}
						>
							Next page
						</button>
					</div>
				</div>

				<p className="sr-only">
					Highlighted values add filters. Select the rest of a row to inspect
					the complete event.
				</p>

				{eventsQuery.isLoading ? (
					<div className="muted">Loading events...</div>
				) : null}
				{eventsQuery.isError ? (
					<div className="error-banner">
						Failed to load events.{" "}
						{eventsQuery.error instanceof Error
							? eventsQuery.error.message
							: "Unknown error"}
					</div>
				) : null}
				{!eventsQuery.isLoading &&
				!eventsQuery.isError &&
				(eventsQuery.data?.items.length ?? 0) === 0 ? (
					<div className="empty-state">No events match these filters.</div>
				) : null}
				{events.length ? (
					<div className="table-wrap audit-table-wrap">
						<table>
							<thead>
								<tr>
									<th>Time</th>
									<th className="audit-value-header">Entity</th>
									<th className="audit-value-header audit-action-header">
										Action
									</th>
									<th className="audit-value-header">Actor</th>
									<th className="audit-value-header">Initiator</th>
									<th className="audit-value-header">Collection</th>
									<th>Summary</th>
								</tr>
							</thead>
							<tbody>
								{events.map((event) => {
									const collection =
										event.collection_id == null
											? undefined
											: collectionsById.get(event.collection_id);
									const actor = formatEventActor(event);
									const initiator = formatEventInitiator(event);
									return (
										<tr
											key={event.id}
											className="activity-detail-row"
											data-inspecting={event.id === selectedId || undefined}
											tabIndex={0}
											onClick={() => setSelectedId(event.id)}
											onKeyDown={(keyboardEvent) => {
												if (
													keyboardEvent.target ===
														keyboardEvent.currentTarget &&
													(keyboardEvent.key === "Enter" ||
														keyboardEvent.key === " ")
												) {
													keyboardEvent.preventDefault();
													setSelectedId(event.id);
												}
											}}
											aria-label={`View details for event ${event.event_id}`}
										>
											<td className="audit-time-cell">
												{formatTimestamp(event.occurred_at)}
											</td>
											<td className="audit-value-cell audit-entity-cell">
												{event.entity_name ? (
													<DrilldownButton
														ariaLabel={`Show events recorded as ${event.entity_name}`}
														onDrilldown={() => drillInto(event, "entityName")}
														title="Find events recorded under this name across IDs"
													>
														<span className="audit-cell-primary">
															{event.entity_name}
														</span>
													</DrilldownButton>
												) : null}
												<DrilldownButton
													ariaLabel={`Drill down to entity ${formatEntity(event)}`}
													onDrilldown={() => drillInto(event, "entity")}
													title={`${formatEntityReference(event)} · Add this entity to the active filters`}
												>
													<span className="muted">
														{formatEntityReference(event)}
													</span>
												</DrilldownButton>
											</td>
											<td className="audit-value-cell">
												<DrilldownButton
													ariaLabel={`Drill down to action ${event.action}`}
													onDrilldown={() => drillInto(event, "action")}
												>
													<span className="audit-action-value">
														{event.action}
													</span>
												</DrilldownButton>
											</td>
											<td className="audit-value-cell">
												<DrilldownButton
													ariaLabel={`Drill down to actor ${actor}`}
													onDrilldown={() => drillInto(event, "actor")}
												>
													{actor}
												</DrilldownButton>
											</td>
											<td className="audit-value-cell">
												{event.provenance.initiator ? (
													<DrilldownButton
														ariaLabel={`Drill down to initiator ${initiator}`}
														onDrilldown={() => drillInto(event, "initiator")}
													>
														{initiator}
													</DrilldownButton>
												) : (
													<span className="audit-static-value">
														{initiator}
													</span>
												)}
											</td>
											<td className="audit-value-cell">
												{event.collection_id == null ? (
													<span className="audit-static-value">n/a</span>
												) : (
													<DrilldownButton
														ariaLabel={`Drill down to collection ${formatCollection(
															event.collection_id,
															collectionsById,
														)}`}
														onDrilldown={() => drillInto(event, "collection")}
														title={`${formatCollection(
															event.collection_id,
															collectionsById,
														)}${collection?.description ? ` · ${collection.description}` : ""} · Add this collection to the active filters`}
													>
														<span className="audit-cell-primary">
															{collection?.name ?? "Collection"} #
															{event.collection_id}
														</span>
													</DrilldownButton>
												)}
											</td>
											<td className="audit-summary-cell">
												<span className="audit-summary-text">
													{event.summary}
												</span>
											</td>
										</tr>
									);
								})}
							</tbody>
						</table>
					</div>
				) : null}
			</article>
		</WorkflowDesk>
	);
}

"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
	FormEvent,
	type KeyboardEvent as ReactKeyboardEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { ClassSchemaStatus } from "@/components/class-schema-status";
import { CollectionDirectoryLookup } from "@/components/collection-directory-lookup";
import { ComputedFieldsPanel } from "@/components/computed-fields-panel";
import { FieldDiscoveryPanel } from "@/components/field-discovery-panel";
import { InlineFieldEditTrigger } from "@/components/inline-field-edit-trigger";
import { PeekButton } from "@/components/investigations";
import { PinButton } from "@/components/pin-button";
import { RemoteInvocationsPanel } from "@/components/remote-invocations-panel";
import { ResourceActivityPanel } from "@/components/resource-activity-panel";
import { fetchClassRelations } from "@/lib/api/class-relations";
import { fetchExpandedClass } from "@/lib/api/classes";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	deleteApiV1ClassesByClassId,
	patchApiV1ClassesByClassId,
} from "@/lib/api/generated/client";
import type {
	HubuumClassExpanded,
	UpdateHubuumClass,
} from "@/lib/api/generated/models";
import {
	fetchClassesByIds,
	fetchCollectionDirectory,
} from "@/lib/api/resource-directory";
import { supportsSchemaRevisions } from "@/lib/api/schema-evolution";
import { presentClassRelation } from "@/lib/class-relation-presentation";
import { useConfirm } from "@/lib/confirm-context";
import {
	EDIT_STATE_EVENT,
	type EditStateEventDetail,
	TITLE_STATE_EVENT,
} from "@/lib/create-events";
import { summarizeJsonDocument } from "@/lib/json-inspector";
import { trackRecentItem } from "@/lib/recent-items";
import {
	objectNameHistoryHref,
	resourceHistoryHref,
} from "@/lib/resource-history";
import {
	directoryLookupStatus,
	useDirectorySearch,
} from "@/lib/use-directory-search";
import { useEscapeToCancel } from "@/lib/use-escape-to-cancel";

const JsonEditor = dynamic(
	() => import("@/components/json-editor").then((module) => module.JsonEditor),
	{ loading: () => <p role="status">Loading editor…</p> },
);

type ClassDetailProps = {
	classId: number;
};

type EditableField =
	| "name"
	| "description"
	| "collection"
	| "validate_schema"
	| "json_schema";

const ALL_EDITABLE_FIELDS: EditableField[] = [
	"name",
	"description",
	"collection",
	"validate_schema",
	"json_schema",
];

async function fetchClass(classId: number): Promise<HubuumClassExpanded> {
	return fetchExpandedClass(classId);
}

function formatTimestamp(value: string): string {
	const parsed = new Date(value);
	if (Number.isNaN(parsed.getTime())) {
		return value;
	}

	return parsed.toLocaleString();
}

function renderFieldText(value: string): string {
	return value.trim() ? value : "No value";
}

function stringifyJsonSchema(value: unknown): string {
	if (value === undefined) {
		return "";
	}

	const formatted = JSON.stringify(value, null, 2);
	return formatted ?? "";
}

export function ClassDetail({ classId }: ClassDetailProps) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const confirm = useConfirm();

	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	const [collectionId, setCollectionId] = useState("");
	const [validateSchema, setValidateSchema] = useState(false);
	const [jsonSchemaInput, setJsonSchemaInput] = useState("");
	const [initialized, setInitialized] = useState(false);
	const [editingFields, setEditingFields] = useState<EditableField[]>([]);
	const [isSchemaExpanded, setSchemaExpanded] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [formSuccess, setFormSuccess] = useState<string | null>(null);
	const nameInputRef = useRef<HTMLInputElement | null>(null);
	const descriptionInputRef = useRef<HTMLInputElement | null>(null);
	const collectionInputRef = useRef<HTMLInputElement | null>(null);
	const validateSchemaInputRef = useRef<HTMLInputElement | null>(null);
	const jsonSchemaEditorRef = useRef<HTMLDivElement | null>(null);

	const classQuery = useQuery({
		queryKey: ["class", classId],
		queryFn: async () => fetchClass(classId),
	});
	// Class sections mount after the initial request, past native fragment navigation.
	useEffect(() => {
		if (!classQuery.isSuccess || !window.location.hash) return;
		document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
	}, [classQuery.isSuccess]);

	const schemaSupportQuery = useQuery({
		queryKey: ["schema-support", classId],
		queryFn: ({ signal }) => supportsSchemaRevisions(classId, signal),
		enabled: classQuery.isSuccess,
		retry: false,
	});
	const legacySchemaEditing = schemaSupportQuery.data === false;
	const collectionDirectory = useDirectorySearch({
		queryKey: ["class-detail-collection-directory", classId],
		queryFn: fetchCollectionDirectory,
	});
	const classRelationsQuery = useQuery({
		queryKey: ["class-relations", "detail", classId],
		queryFn: async () => fetchClassRelations(classId),
	});
	const relatedClassIds = useMemo(() => {
		const ids = new Set<number>();
		for (const relation of classRelationsQuery.data ?? []) {
			ids.add(relation.from_hubuum_class_id);
			ids.add(relation.to_hubuum_class_id);
		}
		ids.delete(classId);
		return Array.from(ids).sort((left, right) => left - right);
	}, [classId, classRelationsQuery.data]);
	const relatedClassesQuery = useQuery({
		queryKey: ["classes", "class-detail", classId, relatedClassIds],
		queryFn: async () => fetchClassesByIds(relatedClassIds),
		enabled: relatedClassIds.length > 0,
	});

	useEffect(() => {
		if (!classQuery.data) {
			return;
		}

		if (!initialized || editingFields.length === 0) {
			setName(classQuery.data.name);
			setDescription(classQuery.data.description ?? "");
			setCollectionId(String(classQuery.data.collection.id));
			setValidateSchema(classQuery.data.validate_schema);
			setJsonSchemaInput(stringifyJsonSchema(classQuery.data.json_schema));
			setInitialized(true);
		}
	}, [classQuery.data, editingFields.length, initialized]);

	useEffect(() => {
		const lastEditingField = editingFields.at(-1);
		if (lastEditingField === "name") {
			nameInputRef.current?.focus();
		} else if (lastEditingField === "description") {
			descriptionInputRef.current?.focus();
		} else if (lastEditingField === "collection") {
			collectionInputRef.current?.focus();
		} else if (lastEditingField === "validate_schema") {
			validateSchemaInputRef.current?.focus();
		} else if (lastEditingField === "json_schema") {
			const frame = window.requestAnimationFrame(() => {
				jsonSchemaEditorRef.current
					?.querySelector<HTMLElement>(".cm-content, textarea")
					?.focus();
			});
			return () => window.cancelAnimationFrame(frame);
		}
	}, [editingFields]);

	useEffect(() => {
		const classData = classQuery.data;
		if (!classData) {
			return;
		}

		trackRecentItem({
			type: "class",
			id: classData.id,
			name: classData.name,
			collectionId: classData.collection.id,
		});
	}, [classQuery.data]);

	const updateMutation = useMutation({
		mutationFn: async (payload: UpdateHubuumClass) => {
			const response = await patchApiV1ClassesByClassId(classId, payload, {
				credentials: "include",
			});

			if (response.status !== 200) {
				throw new Error(
					getApiErrorMessage(response.data, "Failed to update class."),
				);
			}
		},
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["class", classId] });
			await queryClient.invalidateQueries({ queryKey: ["classes"] });
			await queryClient.invalidateQueries({
				queryKey: ["classes", "object-explorer"],
			});
			await queryClient.invalidateQueries({
				queryKey: ["classes", "relations-explorer"],
			});
			setEditingFields([]);
			setFormError(null);
			setFormSuccess("Class updated.");
		},
		onError: (error) => {
			setFormSuccess(null);
			setFormError(
				error instanceof Error ? error.message : "Failed to update class.",
			);
		},
	});

	const deleteMutation = useMutation({
		mutationFn: async () => {
			const response = await deleteApiV1ClassesByClassId(classId, {
				credentials: "include",
			});

			if (response.status !== 204) {
				throw new Error(
					getApiErrorMessage(response.data, "Failed to delete class."),
				);
			}
		},
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["classes"] });
			await queryClient.invalidateQueries({
				queryKey: ["classes", "object-explorer"],
			});
			await queryClient.invalidateQueries({
				queryKey: ["classes", "relations-explorer"],
			});
			router.push("/classes");
			router.refresh();
		},
		onError: (error) => {
			setFormSuccess(null);
			setFormError(
				error instanceof Error ? error.message : "Failed to delete class.",
			);
		},
	});

	function resetFieldDraft(
		field: EditableField,
		classData: HubuumClassExpanded,
	) {
		if (field === "name") {
			setName(classData.name);
			return;
		}

		if (field === "description") {
			setDescription(classData.description ?? "");
			return;
		}

		if (field === "collection") {
			setCollectionId(String(classData.collection.id));
			return;
		}

		if (field === "validate_schema") {
			setValidateSchema(classData.validate_schema);
			return;
		}

		setJsonSchemaInput(stringifyJsonSchema(classData.json_schema));
	}

	function toggleFieldEditing(
		field: EditableField,
		classData: HubuumClassExpanded,
	) {
		setFormError(null);
		setFormSuccess(null);

		if (editingFields.includes(field)) {
			resetFieldDraft(field, classData);
			setEditingFields((current) =>
				current.filter((currentField) => currentField !== field),
			);
			return;
		}

		setEditingFields((current) => [...current, field]);
	}

	const hasActiveEdits = editingFields.length > 0;
	const isSavingOrDeleting =
		updateMutation.isPending || deleteMutation.isPending;
	const beginGlobalEdit = useCallback(() => {
		if (hasActiveEdits || isSavingOrDeleting) {
			return;
		}

		setFormError(null);
		setFormSuccess(null);
		setEditingFields(
			legacySchemaEditing
				? ALL_EDITABLE_FIELDS
				: ["name", "description", "collection"],
		);
	}, [hasActiveEdits, isSavingOrDeleting, legacySchemaEditing]);

	const cancelActiveEdits = useCallback(() => {
		const classData = classQuery.data;
		if (!classData || editingFields.length === 0) {
			return;
		}

		setName(classData.name);
		setDescription(classData.description ?? "");
		setCollectionId(String(classData.collection.id));
		setValidateSchema(classData.validate_schema);
		setJsonSchemaInput(stringifyJsonSchema(classData.json_schema));
		setEditingFields([]);
		setFormError(null);
		setFormSuccess(null);
	}, [classQuery.data, editingFields.length]);

	useEffect(() => {
		const detail: EditStateEventDetail = {
			label: "Edit class",
			inline: true,
			editHandler:
				!hasActiveEdits && !isSavingOrDeleting ? beginGlobalEdit : null,
		};

		window.dispatchEvent(new CustomEvent(EDIT_STATE_EVENT, { detail }));

		return () => {
			window.dispatchEvent(
				new CustomEvent(EDIT_STATE_EVENT, {
					detail: { label: "Edit class", editHandler: null },
				}),
			);
		};
	}, [beginGlobalEdit, hasActiveEdits, isSavingOrDeleting]);

	useEffect(() => {
		const classData = classQuery.data;
		if (!classData) {
			return;
		}

		window.dispatchEvent(
			new CustomEvent(TITLE_STATE_EVENT, {
				detail: {
					title: classData.name,
					pin: null,
				},
			}),
		);

		return () => {
			window.dispatchEvent(
				new CustomEvent(TITLE_STATE_EVENT, {
					detail: { title: null, pin: null },
				}),
			);
		};
	}, [classQuery.data]);

	useEscapeToCancel({
		enabled: hasActiveEdits && !isSavingOrDeleting,
		onCancel: cancelActiveEdits,
	});

	function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setFormError(null);
		setFormSuccess(null);

		const parsedCollectionId = Number.parseInt(collectionId, 10);
		if (!Number.isFinite(parsedCollectionId) || parsedCollectionId < 1) {
			setFormError("Collection is required.");
			return;
		}

		let parsedJsonSchema: unknown;
		if (
			legacySchemaEditing &&
			editingFields.includes("json_schema") &&
			jsonSchemaInput.trim()
		) {
			try {
				parsedJsonSchema = JSON.parse(jsonSchemaInput);
			} catch {
				setFormError("JSON schema is not valid JSON.");
				return;
			}
		}

		const payload: UpdateHubuumClass = {
			name: name.trim(),
			description: description.trim(),
			collection_id: parsedCollectionId,
		};

		if (legacySchemaEditing && editingFields.includes("validate_schema")) {
			payload.validate_schema = validateSchema;
		}
		if (legacySchemaEditing && parsedJsonSchema !== undefined) {
			payload.json_schema = parsedJsonSchema;
		}

		updateMutation.mutate(payload);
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

	async function onDelete() {
		setFormError(null);
		setFormSuccess(null);
		const classLabel = classQuery.data?.name ?? "this class";
		const confirmed = await confirm({
			title: `Delete ${classLabel}?`,
			description: "This removes the class and cannot be undone.",
			confirmLabel: "Delete",
			tone: "danger",
		});
		if (!confirmed) {
			return;
		}

		deleteMutation.mutate();
	}

	if (classQuery.isLoading) {
		return <div className="card">Loading class...</div>;
	}

	if (classQuery.isError) {
		return (
			<div className="card error-banner">
				Failed to load class.{" "}
				{classQuery.error instanceof Error
					? classQuery.error.message
					: "Unknown error"}
			</div>
		);
	}

	const classData = classQuery.data;
	if (!classData) {
		return <div className="card error-banner">Class data is unavailable.</div>;
	}

	const classNameById = new Map<number, string>();
	for (const item of relatedClassesQuery.data ?? []) {
		classNameById.set(item.id, item.name);
	}
	const directRelations = classRelationsQuery.data ?? [];
	const relatedRelations = directRelations
		.map((relation) => ({
			relation,
			...presentClassRelation(relation, classId),
		}))
		.sort((left, right) =>
			renderClassLabel(left.relatedClassId).localeCompare(
				renderClassLabel(right.relatedClassId),
			),
		);
	const visibleRelatedRelations = relatedRelations.slice(0, 6);
	const collectionLabel = classData.collection.name;
	const selectedCollection =
		String(classData.collection.id) === collectionId
			? classData.collection
			: collectionDirectory.query.data?.items.find(
					(collection) => String(collection.id) === collectionId,
				);
	const schemaPreview = stringifyJsonSchema(classData.json_schema);
	const schemaSummary =
		classData.json_schema === undefined
			? []
			: summarizeJsonDocument(classData.json_schema);

	function renderClassLabel(relatedClassId: number) {
		const relatedClassName = classNameById.get(relatedClassId);
		return relatedClassName ?? `Class #${relatedClassId}`;
	}

	return (
		<section className="stack resource-detail-page">
			<header className="card resource-detail-header">
				<div className="resource-detail-heading">
					<div className="detail-title-line">
						<h1 className="detail-title">{classData.name}</h1>
						<PeekButton
							resource={{ type: "class", classId }}
							name={classData.name}
						/>
						<PinButton
							type="class"
							id={classData.id}
							name={classData.name}
							collectionId={classData.collection.id}
							collectionName={classData.collection.name}
						/>
					</div>
					<div className="resource-detail-header-actions">
						{!hasActiveEdits ? (
							<button
								type="button"
								className="ghost"
								title="Edit class (E)"
								onClick={beginGlobalEdit}
								disabled={isSavingOrDeleting}
							>
								Edit class
							</button>
						) : null}
						<Link
							className="link-chip"
							href={`/objects?create=1&classId=${classId}`}
						>
							Create object
						</Link>
						<Link
							className="link-chip link-chip--primary"
							href={`/objects?classId=${classId}`}
						>
							Browse objects
						</Link>
					</div>
				</div>
				<nav aria-label="Class sections" className="resource-detail-nav">
					<div>
						<a href="#class-field-discovery">Discover fields</a>
						<a href="#computed-fields">Computed fields</a>
						<a href="#remote-invocations">Remote invocations</a>
						<a href="#resource-activity">Audit and history</a>
					</div>
					<div>
						<Link href={`/classes/${classId}/query-usage`}>Query usage</Link>
						<Link href={resourceHistoryHref({ type: "class", classId })}>
							Browse history
						</Link>
						<Link href={objectNameHistoryHref(classId)}>
							Object history by name
						</Link>
						<Link href={`/classes/${classId}/graph`}>Neighborhood graph</Link>
					</div>
				</nav>
			</header>
			<div className="class-detail-primary-grid">
				<form
					className="card stack class-detail-definition-card"
					onSubmit={onSubmit}
					onKeyDownCapture={onSubmitShortcut}
				>
					<div className="object-detail-list resource-detail-field-grid">
						<section
							className={`object-detail-row${editingFields.includes("name") ? " is-editing" : ""}`}
						>
							<div className="object-detail-label">Name</div>
							<div className="object-detail-body">
								{editingFields.includes("name") ? (
									<label className="control-field">
										<span className="sr-only">Class name</span>
										<input
											ref={nameInputRef}
											required
											value={name}
											onChange={(event) => setName(event.target.value)}
										/>
									</label>
								) : (
									<InlineFieldEditTrigger
										fieldLabel="class name"
										valueText={renderFieldText(classData.name)}
										onClick={() => toggleFieldEditing("name", classData)}
									>
										{renderFieldText(classData.name)}
									</InlineFieldEditTrigger>
								)}
							</div>
							<div className="object-detail-row-actions">
								{editingFields.includes("name") ? (
									<button
										type="button"
										className="ghost"
										onClick={() => toggleFieldEditing("name", classData)}
									>
										Cancel
									</button>
								) : null}
							</div>
						</section>

						<section
							className={`object-detail-row${editingFields.includes("collection") ? " is-editing" : ""}`}
						>
							<div className="object-detail-label">Collection</div>
							<div className="object-detail-body">
								{editingFields.includes("collection") ? (
									<div className="control-field">
										<label
											htmlFor="class-detail-collection"
											className="sr-only"
										>
											Collection
										</label>
										<div className="directory-id-lookup-control">
											<input
												ref={collectionInputRef}
												id="class-detail-collection"
												required
												type="number"
												min={1}
												value={collectionId}
												onChange={(event) => {
													setCollectionId(event.target.value);
													collectionDirectory.setSearch(event.target.value);
												}}
												placeholder="Collection ID"
											/>
											<CollectionDirectoryLookup
												collections={
													collectionDirectory.query.data?.items ?? []
												}
												helperText={directoryLookupStatus({
													count:
														collectionDirectory.query.data?.items.length ?? 0,
													isError: collectionDirectory.query.isError,
													isLoading: collectionDirectory.query.isLoading,
													isPartial: Boolean(
														collectionDirectory.query.data?.isPartial,
													),
													isReady: collectionDirectory.isReady,
													minimumLength: collectionDirectory.minimumLength,
													resourcePlural: "collections",
													resourceSingular: "collection",
													term: collectionDirectory.term,
												})}
												idPrefix="class-detail-collection-directory"
												onChange={collectionDirectory.setSearch}
												onSelect={(collection) => {
													setCollectionId(String(collection.id));
												}}
												value={collectionDirectory.search}
											/>
										</div>
										{selectedCollection ? (
											<small className="field-note">
												Selected: {selectedCollection.name} (#
												{selectedCollection.id})
											</small>
										) : null}
									</div>
								) : (
									<InlineFieldEditTrigger
										fieldLabel="class collection"
										valueText={collectionLabel}
										onClick={() => toggleFieldEditing("collection", classData)}
									>
										{collectionLabel}
									</InlineFieldEditTrigger>
								)}
							</div>
							<div className="object-detail-row-actions">
								{editingFields.includes("collection") ? (
									<button
										type="button"
										className="ghost"
										onClick={() => toggleFieldEditing("collection", classData)}
									>
										Cancel
									</button>
								) : null}
							</div>
						</section>

						<section
							className={`object-detail-row resource-description-row${editingFields.includes("description") ? " is-editing" : ""}`}
						>
							<div className="object-detail-label">Description</div>
							<div className="object-detail-body">
								{editingFields.includes("description") ? (
									<label className="control-field">
										<span className="sr-only">Class description</span>
										<input
											ref={descriptionInputRef}
											required
											value={description}
											onChange={(event) => setDescription(event.target.value)}
										/>
									</label>
								) : (
									<InlineFieldEditTrigger
										fieldLabel="class description"
										valueText={renderFieldText(classData.description ?? "")}
										onClick={() => toggleFieldEditing("description", classData)}
									>
										{renderFieldText(classData.description ?? "")}
									</InlineFieldEditTrigger>
								)}
							</div>
							<div className="object-detail-row-actions">
								{editingFields.includes("description") ? (
									<button
										type="button"
										className="ghost"
										onClick={() => toggleFieldEditing("description", classData)}
									>
										Cancel
									</button>
								) : null}
							</div>
						</section>

						{legacySchemaEditing ? (
							<section
								className={`object-detail-row${editingFields.includes("validate_schema") ? " is-editing" : ""}`}
							>
								<div className="object-detail-label">Schema validation</div>
								<div className="object-detail-body">
									{editingFields.includes("validate_schema") ? (
										<label className="control-check">
											<input
												ref={validateSchemaInputRef}
												type="checkbox"
												checked={validateSchema}
												onChange={(event) =>
													setValidateSchema(event.target.checked)
												}
											/>
											<span>Validate objects against JSON schema</span>
										</label>
									) : (
										<InlineFieldEditTrigger
											fieldLabel="schema validation"
											valueText={
												classData.validate_schema ? "Enabled" : "Disabled"
											}
											onClick={() =>
												toggleFieldEditing("validate_schema", classData)
											}
										>
											{classData.validate_schema ? "Enabled" : "Disabled"}
										</InlineFieldEditTrigger>
									)}
								</div>
								<div className="object-detail-row-actions">
									{editingFields.includes("validate_schema") ? (
										<button
											type="button"
											className="ghost"
											onClick={() =>
												toggleFieldEditing("validate_schema", classData)
											}
										>
											Cancel
										</button>
									) : null}
								</div>
							</section>
						) : null}
					</div>

					{legacySchemaEditing ? (
						<div className="object-detail-list class-detail-schema-panel">
							<section
								className={`object-detail-row object-detail-row--data${editingFields.includes("json_schema") ? " is-editing" : ""}`}
							>
								<div className="object-detail-label">JSON schema</div>
								<div className="object-detail-body">
									{editingFields.includes("json_schema") ? (
										<div ref={jsonSchemaEditorRef}>
											<JsonEditor
												id="class-detail-json-schema"
												label="JSON schema (optional)"
												value={jsonSchemaInput}
												onChange={setJsonSchemaInput}
												placeholder='{"type":"object","properties":{"name":{"type":"string"}}}'
												mode="schema"
												rows={8}
												helperText="Use a JSON Schema object for object validation preview and backend enforcement."
											/>
										</div>
									) : (
										<InlineFieldEditTrigger
											className={`inline-field-edit-trigger--complex${isSchemaExpanded ? " is-expanded" : ""}`}
											fieldLabel="JSON schema"
											valueText={
												classData.json_schema === undefined
													? "No JSON schema defined"
													: "JSON schema configured"
											}
											onClick={() =>
												toggleFieldEditing("json_schema", classData)
											}
										>
											{classData.json_schema === undefined ? (
												<span className="muted">No JSON schema defined.</span>
											) : (
												<span className="inline-schema-preview">
													{schemaSummary.length > 0 ? (
														<span className="inline-schema-summary">
															{schemaSummary.join(" · ")}
														</span>
													) : null}
													<span className="inline-schema-code">
														{schemaPreview}
													</span>
												</span>
											)}
										</InlineFieldEditTrigger>
									)}
								</div>
								<div className="object-detail-row-actions">
									{editingFields.includes("json_schema") ? (
										<button
											type="button"
											className="ghost"
											onClick={() =>
												toggleFieldEditing("json_schema", classData)
											}
										>
											Cancel
										</button>
									) : classData.json_schema !== undefined ? (
										<button
											type="button"
											className="ghost"
											onClick={() => setSchemaExpanded((current) => !current)}
										>
											{isSchemaExpanded ? "Collapse" : "Expand"}
										</button>
									) : null}
								</div>
							</section>
						</div>
					) : (
						<>
							{schemaSupportQuery.data === true ? (
								<ClassSchemaStatus classId={classId} />
							) : null}
							{schemaSupportQuery.isPending ? (
								<p role="status">Loading schema capabilities…</p>
							) : null}
							{schemaSupportQuery.isError ? (
								<div className="stack">
									<p role="alert">
										Could not check schema capabilities.{" "}
										{schemaSupportQuery.error.message}
									</p>
									<button
										type="button"
										className="ghost"
										onClick={() => void schemaSupportQuery.refetch()}
									>
										Retry schema check
									</button>
								</div>
							) : null}
						</>
					)}

					{formError ? <div className="error-banner">{formError}</div> : null}
					{formSuccess ? <div className="muted">{formSuccess}</div> : null}

					<footer className="class-detail-form-footer">
						{hasActiveEdits ? (
							<div className="form-actions">
								<button type="submit" disabled={updateMutation.isPending}>
									{updateMutation.isPending ? "Saving..." : "Save changes"}
								</button>
								<button
									type="button"
									className="ghost"
									onClick={cancelActiveEdits}
									disabled={updateMutation.isPending}
								>
									Cancel
								</button>
							</div>
						) : (
							<p className="resource-detail-record-times">
								<span>Created {formatTimestamp(classData.created_at)}</span>
								<span>Updated {formatTimestamp(classData.updated_at)}</span>
							</p>
						)}
						{hasActiveEdits ? null : (
							<button
								type="button"
								className="danger"
								onClick={onDelete}
								disabled={deleteMutation.isPending}
							>
								{deleteMutation.isPending ? "Deleting..." : "Delete class"}
							</button>
						)}
					</footer>
				</form>
				<section
					className="card stack class-detail-relations-card"
					aria-label="Class relations"
				>
					<header>
						<div className="class-detail-relations-title-line">
							<h2>Relations</h2>
							{!classRelationsQuery.isLoading &&
							!classRelationsQuery.isError ? (
								<span className="relation-depth-badge relation-depth-badge--direct">
									{directRelations.length} direct
								</span>
							) : null}
						</div>
						<div className="class-detail-relations-actions">
							<Link
								className="link-chip"
								href={`/relations/classes?classId=${classId}&classView=direct&create=1`}
							>
								New relation
							</Link>
							<Link
								className="link-chip"
								href={`/relations/classes?classId=${classId}&classView=connected`}
							>
								Browse relations
							</Link>
						</div>
					</header>

					{classRelationsQuery.isLoading ? (
						<div className="muted">Loading direct class relations...</div>
					) : null}
					{classRelationsQuery.isError ? (
						<div className="error-banner">
							Failed to load class relations.{" "}
							{classRelationsQuery.error instanceof Error
								? classRelationsQuery.error.message
								: "Unknown error"}
						</div>
					) : null}
					{!classRelationsQuery.isLoading && !classRelationsQuery.isError ? (
						directRelations.length === 0 ? (
							<div className="class-detail-relations-empty">
								<strong>No direct connections yet</strong>
								<p className="muted">
									Connect this class to make related objects and paths
									discoverable.
								</p>
							</div>
						) : (
							<div className="class-detail-relations-list">
								{visibleRelatedRelations.map(
									({ relation, relatedClassId, direction, alias }) => (
										<div className="class-detail-connection" key={relation.id}>
											<PeekButton
												resource={{ type: "class", classId: relatedClassId }}
												name={renderClassLabel(relatedClassId)}
											/>
											<Link
												className="class-detail-relation-row"
												href={`/classes/${relatedClassId}`}
											>
												<span className="class-detail-relation-copy">
													<strong>{renderClassLabel(relatedClassId)}</strong>
													<span>
														{alias?.trim() || `Relation #${relation.id}`}
													</span>
												</span>
												<span className="class-detail-relation-direction">
													{direction}
												</span>
												<span aria-hidden="true">→</span>
											</Link>
										</div>
									),
								)}
								{relatedRelations.length > visibleRelatedRelations.length ? (
									<Link
										className="class-detail-relations-more"
										href={`/relations/classes?classId=${classId}&classView=connected`}
									>
										View all {relatedRelations.length} connections
									</Link>
								) : null}
							</div>
						)
					) : null}
					{relatedClassesQuery.isError ? (
						<div className="muted">
							Could not load class names automatically. Showing IDs instead.
						</div>
					) : null}
				</section>
			</div>

			<FieldDiscoveryPanel classId={classId} />

			<ComputedFieldsPanel
				classId={classId}
				className={classData.name}
				collectionName={collectionLabel}
				jsonSchema={classData.json_schema}
			/>

			<RemoteInvocationsPanel
				collectionId={classData.collection.id}
				subject={{ type: "class", class_id: classId }}
				subjectLabel={`class "${classData.name}"`}
				subjectType="class"
			/>

			<ResourceActivityPanel
				resourceName={classData.name}
				scope={{ type: "class", classId }}
				title="Class audit and history"
			/>
		</section>
	);
}

"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import { RecordFacts, useWorkbenchRows } from "@/components/workbench-panel";
import { CreateModal } from "@/components/create-modal";
import { ResourceIndexHeading } from "@/components/resource-index-heading";
import { TableExportMenu } from "@/components/table-export-menu";
import { TablePagination } from "@/components/table-pagination";
import { matchesFreeTextSearch } from "@/lib/resource-search";
import { useConfirm } from "@/lib/confirm-context";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	deleteApiV1IamGroupsByGroupId,
	getApiV1IamGroups,
	getApiV1IamGroupsByGroupIdMembers,
	postApiV1IamGroups,
} from "@/lib/api/generated/client";
import {
	OPEN_CREATE_EVENT,
	type OpenCreateEventDetail,
} from "@/lib/create-events";
import {
	type ConsoleGroup,
	isProviderManagedGroup,
	normalizeIdentityScope,
	type ScopedNewGroup,
} from "@/lib/identity-scopes";
import { buildResourceSummary } from "@/lib/resource-summary";
import type { TableExportView } from "@/lib/table-export";
import { useCursorPagination } from "@/lib/use-cursor-pagination";

type GroupsPageData = {
	groups: ConsoleGroup[];
	nextCursor: string | null;
	prevCursor: string | null;
	totalCount: number | null;
};

async function fetchGroups(
	limit: number,
	cursor?: string,
): Promise<GroupsPageData> {
	const response = await getApiV1IamGroups(
		{ cursor, include_total: true, limit, sort: "id.asc" },
		{
			credentials: "include",
		},
	);

	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to load groups."),
		);
	}

	const totalCountHeader = response.headers.get("X-Total-Count");
	const totalCount = totalCountHeader
		? Number.parseInt(totalCountHeader, 10)
		: null;

	return {
		groups: response.data,
		nextCursor: response.headers.get("X-Next-Cursor"),
		prevCursor: response.headers.get("X-Prev-Cursor"),
		totalCount: Number.isFinite(totalCount) ? totalCount : null,
	};
}

async function fetchGroupMemberCount(groupId: number): Promise<number> {
	const response = await getApiV1IamGroupsByGroupIdMembers(
		groupId,
		{ include_total: true, limit: 1 },
		{
			credentials: "include",
		},
	);

	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(
				response.data,
				`Failed to load members for group #${groupId}.`,
			),
		);
	}

	const totalCount = Number.parseInt(
		response.headers.get("X-Total-Count") ?? "",
		10,
	);
	if (!Number.isFinite(totalCount)) {
		throw new Error(`Group #${groupId} did not return an exact member count.`);
	}

	return totalCount;
}

export function AdminGroupsTable() {
	const queryClient = useQueryClient();
	const confirm = useConfirm();
	const pagination = useCursorPagination({ defaultLimit: 100 });
	const [groupname, setGroupname] = useState("");
	const [description, setDescription] = useState("");
	const [formError, setFormError] = useState<string | null>(null);
	const [formSuccess, setFormSuccess] = useState<string | null>(null);
	const [selectedGroupIds, setSelectedGroupIds] = useState<number[]>([]);
	const [tableError, setTableError] = useState<string | null>(null);
	const [tableSuccess, setTableSuccess] = useState<string | null>(null);
	const [isCreateModalOpen, setCreateModalOpen] = useState(false);
	const query = useQuery({
		queryKey: ["admin-groups", pagination.cursor, pagination.limit],
		queryFn: () => fetchGroups(pagination.limit, pagination.cursor),
	});
	const [needle, setNeedle] = useState("");
	const groups = useMemo(
		() =>
			(query.data?.groups ?? []).filter((group) =>
				matchesFreeTextSearch(
					needle,
					String(group.id),
					group.groupname,
					normalizeIdentityScope(group.identity_scope),
					group.description,
					group.managed_by ?? "local",
				),
			),
		[query.data?.groups, needle],
	);
	const inspector = useWorkbenchRows(groups, "Group");
	const pageGroups = query.data?.groups ?? [];
	const groupIdsKey = pageGroups.map((group) => group.id).join(",");
	const memberCountsQuery = useQuery({
		queryKey: ["admin-group-member-counts", groupIdsKey],
		queryFn: async () => {
			const counts = await Promise.all(
				pageGroups.map(async (group) => {
					const count = await fetchGroupMemberCount(group.id);
					return [group.id, count] as const;
				}),
			);
			return Object.fromEntries(counts) as Record<number, number>;
		},
		enabled: pageGroups.length > 0,
	});
	const createMutation = useMutation({
		mutationFn: async (payload: ScopedNewGroup) => {
			const response = await postApiV1IamGroups(payload, {
				credentials: "include",
			});

			if (response.status !== 201) {
				throw new Error(
					getApiErrorMessage(response.data, "Failed to create group."),
				);
			}
		},
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: ["admin-groups"] });
			await queryClient.invalidateQueries({ queryKey: ["groups"] });
			await queryClient.invalidateQueries({
				queryKey: ["admin-group-member-counts"],
			});
			setGroupname("");
			setDescription("");
			setFormError(null);
			setTableError(null);
			setFormSuccess("Group created.");
			setTableSuccess("Group created.");
			setCreateModalOpen(false);
		},
		onError: (error) => {
			setFormSuccess(null);
			setTableSuccess(null);
			setFormError(
				error instanceof Error ? error.message : "Failed to create group.",
			);
		},
	});
	const deleteMutation = useMutation({
		mutationFn: async (groupIds: number[]) => {
			const results = await Promise.all(
				groupIds.map(async (groupId) => {
					const response = await deleteApiV1IamGroupsByGroupId(groupId, {
						credentials: "include",
					});

					if (response.status !== 204) {
						throw new Error(
							`#${groupId}: ${getApiErrorMessage(response.data, "Failed to delete group.")}`,
						);
					}
				}),
			);
			return results.length;
		},
		onSuccess: async (count) => {
			await queryClient.invalidateQueries({ queryKey: ["admin-groups"] });
			await queryClient.invalidateQueries({ queryKey: ["groups"] });
			await queryClient.invalidateQueries({
				queryKey: ["admin-group-member-counts"],
			});
			setSelectedGroupIds([]);
			setTableError(null);
			setTableSuccess(`${count} group${count === 1 ? "" : "s"} deleted.`);
		},
		onError: (error) => {
			setTableSuccess(null);
			setTableError(
				error instanceof Error
					? error.message
					: "Failed to delete selected groups.",
			);
		},
	});
	useEffect(() => {
		const onOpenCreate = (event: Event) => {
			const customEvent = event as CustomEvent<OpenCreateEventDetail>;
			if (customEvent.detail?.section !== "admin-groups") {
				return;
			}

			setFormError(null);
			setFormSuccess(null);
			setCreateModalOpen(true);
		};

		window.addEventListener(OPEN_CREATE_EVENT, onOpenCreate);
		return () => window.removeEventListener(OPEN_CREATE_EVENT, onOpenCreate);
	}, []);
	const selectableGroups = useMemo(
		() => groups.filter((group) => !isProviderManagedGroup(group)),
		[groups],
	);
	const allSelected =
		selectableGroups.length > 0 &&
		selectedGroupIds.length === selectableGroups.length;
	const exportView = useMemo<TableExportView<ConsoleGroup>>(
		() => ({
			id: "admin-groups",
			fileName: "group-directory-current-page",
			sheetName: "Groups",
			columns: [
				{ key: "id", label: "ID", getValue: (group) => group.id },
				{
					key: "groupname",
					label: "Group name",
					getValue: (group) => group.groupname,
				},
				{
					key: "identity_scope",
					label: "Identity scope",
					getValue: (group) => normalizeIdentityScope(group.identity_scope),
				},
				{
					key: "managed_by",
					label: "Managed by",
					getValue: (group) => group.managed_by ?? "local",
				},
				{
					key: "description",
					label: "Description",
					getValue: (group) => group.description,
				},
				{
					key: "members",
					label: "Members",
					getValue: (group) =>
						memberCountsQuery.isLoading
							? null
							: (memberCountsQuery.data?.[group.id] ?? 0),
				},
				{
					key: "created_at",
					label: "Created",
					getValue: (group) => new Date(group.created_at),
				},
				{
					key: "updated_at",
					label: "Updated",
					getValue: (group) => new Date(group.updated_at),
				},
			],
			rows: groups,
		}),
		[groups, memberCountsQuery.data, memberCountsQuery.isLoading],
	);

	useEffect(() => {
		if (!selectedGroupIds.length) {
			return;
		}

		const existingIds = new Set(selectableGroups.map((group) => group.id));
		setSelectedGroupIds((current) =>
			current.filter((groupId) => existingIds.has(groupId)),
		);
	}, [selectableGroups, selectedGroupIds.length]);

	const resourceSummary = query.data
		? buildResourceSummary({
				loaded: groups.length,
				selected: selectedGroupIds.length,
				total: query.data.totalCount,
			})
		: query.isLoading
			? buildResourceSummary({ status: "Loading…" })
			: [];

	function onSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setFormError(null);
		setFormSuccess(null);
		setTableError(null);
		setTableSuccess(null);

		const trimmedGroupname = groupname.trim();
		if (!trimmedGroupname) {
			setFormError("Group name is required.");
			return;
		}

		const trimmedDescription = description.trim();
		const payload: ScopedNewGroup = {
			groupname: trimmedGroupname,
		};

		if (trimmedDescription) {
			payload.description = trimmedDescription;
		}

		createMutation.mutate(payload);
	}

	function toggleAllGroups(checked: boolean) {
		if (checked) {
			setSelectedGroupIds(selectableGroups.map((group) => group.id));
			return;
		}

		setSelectedGroupIds([]);
	}

	function toggleGroup(groupId: number, checked: boolean) {
		setSelectedGroupIds((current) => {
			if (checked) {
				return current.includes(groupId) ? current : [...current, groupId];
			}
			return current.filter((id) => id !== groupId);
		});
	}

	async function deleteSelectedGroups() {
		const selectableIds = new Set(selectableGroups.map((group) => group.id));
		const deletableGroupIds = selectedGroupIds.filter((groupId) =>
			selectableIds.has(groupId),
		);
		if (!deletableGroupIds.length) {
			return;
		}

		setTableError(null);
		setTableSuccess(null);

		const confirmed = await confirm({
			title: `Delete ${deletableGroupIds.length} selected group${
				deletableGroupIds.length === 1 ? "" : "s"
			}?`,
			description: "This removes the selected groups and cannot be undone.",
			confirmLabel: "Delete",
			tone: "danger",
		});
		if (!confirmed) {
			return;
		}

		deleteMutation.mutate(deletableGroupIds);
	}

	function renderCreateGroupForm() {
		return (
			<form className="stack" onSubmit={onSubmit}>
				<div className="form-grid">
					<div className="info-banner control-field--wide">
						New groups are created in the local identity scope. Provider-managed
						groups are materialized from their source directory.
					</div>
					<label className="control-field">
						<span>Group name</span>
						<input
							required
							value={groupname}
							onChange={(event) => setGroupname(event.target.value)}
							placeholder="e.g. site-admins"
						/>
					</label>

					<label className="control-field control-field--wide">
						<span>Description (optional)</span>
						<input
							value={description}
							onChange={(event) => setDescription(event.target.value)}
							placeholder="Group scope and purpose"
						/>
					</label>
				</div>

				{formError ? <div className="error-banner">{formError}</div> : null}
				{formSuccess ? <div className="muted">{formSuccess}</div> : null}

				<div className="form-actions">
					<button type="submit" disabled={createMutation.isPending}>
						{createMutation.isPending ? "Creating..." : "Create group"}
					</button>
				</div>
			</form>
		);
	}

	if (query.isLoading) {
		return <div className="card">Loading groups...</div>;
	}

	if (query.isError) {
		return (
			<div className="card error-banner">
				Failed to load groups.{" "}
				{query.error instanceof Error ? query.error.message : "Unknown error"}
			</div>
		);
	}

	return (
		<div className="stack">
			<CreateModal
				open={isCreateModalOpen}
				title="Create group"
				onClose={() => setCreateModalOpen(false)}
			>
				{renderCreateGroupForm()}
			</CreateModal>

			<div className="card resource-index">
				<div className="table-header">
					<ResourceIndexHeading
						title="Groups"
						summary={resourceSummary}
						createSection="admin-groups"
						createLabel="New group"
					/>
					<div className="table-tools">
						<input
							type="search"
							aria-label="Find groups on this page"
							placeholder="Find on this page"
							value={needle}
							onChange={(event) => setNeedle(event.target.value)}
						/>
						<TableExportMenu view={exportView} compact />
						<button
							type="button"
							className="danger"
							onClick={deleteSelectedGroups}
							disabled={
								deleteMutation.isPending || selectedGroupIds.length === 0
							}
						>
							{deleteMutation.isPending ? "Deleting..." : "Delete selected"}
						</button>
					</div>
				</div>
				{tableError ? <div className="error-banner">{tableError}</div> : null}
				{tableSuccess ? <div className="muted">{tableSuccess}</div> : null}
				{memberCountsQuery.isError ? (
					<div className="muted">
						Could not load member counts.{" "}
						{memberCountsQuery.error instanceof Error
							? memberCountsQuery.error.message
							: ""}
					</div>
				) : null}

				{needle && groups.length === 0 && (
					<p className="muted" role="status">
						No matches on this page.
					</p>
				)}
				<div className="workbench-split">
					<div className="table-wrap">
						<table>
							<thead>
								<tr>
									<th className="check-col">
										<input
											type="checkbox"
											aria-label="Select all groups"
											checked={allSelected}
											onChange={(event) =>
												toggleAllGroups(event.target.checked)
											}
										/>
									</th>
									<th>ID</th>
									<th>Scope</th>
									<th>Group name</th>
									<th>Managed by</th>
									<th>Description</th>
									<th>Members</th>
									<th>Created</th>
									<th>Updated</th>
								</tr>
							</thead>
							<tbody>
								{groups.map((group) => (
									<tr
										key={group.id}
										data-inspecting={
											inspector.current?.id === group.id || undefined
										}
									>
										<td className="check-col">
											<input
												type="checkbox"
												aria-label={`Select group ${group.groupname}`}
												checked={selectedGroupIds.includes(group.id)}
												disabled={isProviderManagedGroup(group)}
												onChange={(event) =>
													toggleGroup(group.id, event.target.checked)
												}
											/>
										</td>
										<td>{group.id}</td>
										<td>{normalizeIdentityScope(group.identity_scope)}</td>
										<td>
											{inspector.trigger(group, group.groupname)}
											<Link
												className="row-link"
												href={`/admin/groups/${group.id}`}
											>
												{group.groupname}
											</Link>
										</td>
										<td>{group.managed_by ?? "local"}</td>
										<td>{group.description || "-"}</td>
										<td>
											{memberCountsQuery.isLoading
												? "…"
												: (memberCountsQuery.data?.[group.id] ?? 0)}
										</td>
										<td>{new Date(group.created_at).toLocaleString()}</td>
										<td>{new Date(group.updated_at).toLocaleString()}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					{inspector.panel((group) => (
						<RecordFacts
							name={group.groupname}
							href={`/admin/groups/${group.id}`}
							facts={{
								Scope: normalizeIdentityScope(group.identity_scope),
								"Managed by": group.managed_by ?? "local",
								Members: memberCountsQuery.data?.[group.id],
								Description: group.description,
								Created: new Date(group.created_at).toLocaleString(),
							}}
						></RecordFacts>
					))}
				</div>
				{query.data &&
				(query.data.nextCursor ||
					query.data.prevCursor ||
					pagination.hasPrevPage) ? (
					<TablePagination
						hasNextPage={!!query.data.nextCursor}
						hasPrevPage={pagination.hasPrevPage || !!query.data.prevCursor}
						onNextPage={() =>
							query.data?.nextCursor &&
							pagination.goToNextPage(query.data.nextCursor)
						}
						onPrevPage={() =>
							pagination.goToPrevPage(query.data?.prevCursor ?? undefined)
						}
						onFirstPage={pagination.goToFirstPage}
						currentCount={query.data.groups.length}
						totalCount={query.data.totalCount}
					/>
				) : null}
			</div>
		</div>
	);
}

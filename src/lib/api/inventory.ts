import { getApiErrorMessage } from "@/lib/api/errors";
import { fetchResourceHistoryAsOf, type HistoryRecord } from "@/lib/api/events";
import {
	getApiV1ClassesByClassId,
	getApiV1ClassesByClassIdByObjectId,
	getApiV1CollectionsByCollectionId,
} from "@/lib/api/generated/client";
import type {
	Collection,
	HubuumClass,
	HubuumObject,
} from "@/lib/api/generated/models";
import { fetchRelatedGraph } from "@/lib/api/related-graph";
import {
	fetchClassObjectDirectory,
	fetchCollectionClassDirectory,
} from "@/lib/api/resource-directory";
import {
	objectResource,
	parseDestination,
	type Resource,
	resourceId,
	type Step,
} from "@/lib/investigation";
import { isDeletedVersion, versionContains } from "@/lib/resource-history";

export type InventoryItem = Collection | HubuumClass | HubuumObject;

export async function readResource(
	scope: Resource,
	at?: string,
	signal?: AbortSignal,
): Promise<InventoryItem | HistoryRecord> {
	if (at) {
		const record = await fetchResourceHistoryAsOf(scope, at);
		const matches =
			scope.type === "object"
				? "hubuum_class_id" in record &&
					record.hubuum_class_id === scope.classId
				: scope.type === "class"
					? "validate_schema" in record
					: !("collection_id" in record);
		if (
			!matches ||
			isDeletedVersion(record) ||
			record.id !== resourceId(scope) ||
			!versionContains(record, at)
		)
			throw new Error("No matching retained snapshot.");
		return record;
	}
	const options = { credentials: "include" as const, signal };
	const response =
		scope.type === "collection"
			? await getApiV1CollectionsByCollectionId(scope.collectionId, options)
			: scope.type === "class"
				? await getApiV1ClassesByClassId(scope.classId, options)
				: await getApiV1ClassesByClassIdByObjectId(
						scope.classId,
						scope.objectId,
						undefined,
						options,
					);
	if (response.status !== 200)
		throw new Error(getApiErrorMessage(response.data, "Resource unavailable."));
	return response.data;
}

export function comparableFields(item: InventoryItem) {
	const { name, description } = item;
	if ("data" in item)
		return {
			name,
			description,
			collection_id: item.collection_id,
			data: item.data,
		};
	if ("validate_schema" in item)
		return {
			name,
			description,
			collection_id: item.collection_id,
			validate_schema: item.validate_schema,
			json_schema: item.json_schema,
		};
	return { name, description, parent_collection_id: item.parent_collection_id };
}

export async function neighbors(
	scope: Resource,
	signal: AbortSignal,
): Promise<{ items: Step[]; partial: boolean }> {
	if (scope.type === "collection") {
		const directory = await fetchCollectionClassDirectory(
			scope.collectionId,
			"",
		);
		return {
			items: directory.items.map((item) => ({
				resource: { type: "class", classId: item.id },
				name: item.name,
			})),
			partial: directory.isPartial,
		};
	}
	const graph = await fetchRelatedGraph(
		scope,
		{ depth: 1, limit: 50, includeSameClass: true },
		signal,
	);
	const items: Step[] = [];
	for (const node of graph.nodes) {
		const resource = parseDestination(node.href);
		if (resource && node.id !== graph.rootId)
			items.push({ resource, name: node.name });
	}
	return { items, partial: items.length >= 50 };
}

export async function classMembers(classId: number) {
	const directory = await fetchClassObjectDirectory(classId, "");
	return {
		items: directory.items.map((item) => ({
			resource: objectResource(item),
			name: item.name,
		})),
		partial: directory.isPartial,
	};
}

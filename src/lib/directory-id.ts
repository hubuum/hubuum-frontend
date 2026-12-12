export function parseDirectoryId(input: string): string {
	const value = input.trim();
	const id = Number(value);
	return /^\d+$/.test(value) && id > 0 && id <= 2147483647 ? String(id) : "";
}

export type DirectoryItem = {
	id: number;
	name?: string;
	description?: string | null;
	collection?: { id: number; name: string };
	hubuum_class_id?: number;
	parent_collection_id?: number | null;
};

export function directoryItemName(item: DirectoryItem) {
	return item.name ?? String(item.id);
}

export function directoryItemDetail(item: DirectoryItem) {
	let context: string | undefined;
	if (item.collection)
		context = `Collection ${item.collection.name} (#${item.collection.id})`;
	else if (item.hubuum_class_id) context = `Class #${item.hubuum_class_id}`;
	else if ("parent_collection_id" in item)
		context = item.parent_collection_id
			? `Parent collection #${item.parent_collection_id}`
			: "Root collection";
	return [context, item.description?.trim()].filter(Boolean).join(" · ");
}

import { fetchGroupDirectory } from "@/lib/api/group-directory";
import { fetchGroupMemberDirectory } from "@/lib/api/group-member-directory";
import { fetchCollectionDirectory } from "@/lib/api/resource-directory";
import { formatDirectoryIdentity } from "@/lib/identity-scopes";

export type SecurityDirectoryKind = "collection" | "group" | "principal";
export type SecurityTarget = { id: number; name?: string };

export async function fetchSecurityDirectory(
	kind: SecurityDirectoryKind,
	term: string,
) {
	if (kind === "collection") {
		return { ...(await fetchCollectionDirectory(term)), unavailable: null };
	}

	if (kind === "group") {
		const { items, isPartial } = await fetchGroupDirectory(term);
		return {
			items: items.map((group) => ({
				id: group.id,
				name: formatDirectoryIdentity(group),
				description: group.description,
			})),
			isPartial,
			unavailable: null,
		};
	}

	const { candidates, isPartial, unavailableKinds } =
		await fetchGroupMemberDirectory(term);
	return {
		items: candidates.map((entry) => ({
			id: entry.id,
			name: formatDirectoryIdentity(entry),
			description: entry.kind === "human" ? "User" : "Service account",
		})),
		isPartial,
		unavailable: unavailableKinds.length
			? unavailableKinds[0] === "human"
				? "User lookup is unavailable."
				: "Service account lookup is unavailable."
			: null,
	};
}

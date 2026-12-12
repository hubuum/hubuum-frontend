"use client";

import { useEffect } from "react";
import { DirectoryIdField } from "@/components/directory-id-field";
import {
	fetchSecurityDirectory,
	type SecurityDirectoryKind,
	type SecurityTarget,
} from "@/lib/api/security-directory";
import { useDirectorySearch } from "@/lib/use-directory-search";

const labels = {
	collection: "Collection",
	group: "Group",
	principal: "Principal",
};

export function SecurityDirectoryField({
	kind,
	value,
	onChange,
}: {
	kind: SecurityDirectoryKind;
	value: SecurityTarget | null;
	onChange: (target: SecurityTarget | null) => void;
}) {
	const directory = useDirectorySearch({
		queryKey: ["security-directory", kind],
		queryFn: (term) => fetchSecurityDirectory(kind, term),
		enabled: !value?.name,
		minimumLength: 1,
	});
	const resolved = directory.query.data?.items.find(
		(item) => item.id === value?.id,
	);
	useEffect(() => {
		if (resolved && !value?.name)
			onChange({ id: resolved.id, name: resolved.name });
	}, [resolved, value?.name, onChange]);
	return (
		<DirectoryIdField
			directory={directory}
			label={labels[kind]}
			placeholder={
				kind === "collection"
					? "Name or ID"
					: kind === "principal"
						? "Username, scope/name or ID"
						: "Group name, scope/name or ID"
			}
			value={value ? String(value.id) : ""}
			selectedName={value?.name}
			onChange={(id, item) =>
				onChange(id ? { id: Number(id), name: item?.name } : null)
			}
		/>
	);
}

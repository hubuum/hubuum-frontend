"use client";

import { type RefObject, useCallback, useId, useState } from "react";
import { DirectoryLookupPopover } from "@/components/directory-lookup-popover";
import {
	type DirectoryItem,
	directoryItemName,
	parseDirectoryId,
} from "@/lib/directory-id";
import type { useDirectorySearch } from "@/lib/use-directory-search";

type DirectoryIdFieldProps<T extends DirectoryItem> = {
	directory: ReturnType<typeof useDirectorySearch<T>>;
	value: string;
	onChange: (id: string, selected?: T) => void;
	label: string;
	id?: string;
	hideLabel?: boolean;
	placeholder?: string;
	required?: boolean;
	requireMatch?: boolean;
	disabled?: boolean;
	invalid?: boolean;
	inputRef?: RefObject<HTMLInputElement | null>;
	selectedName?: string | null;
	items?: readonly T[];
	nameOf?: (item: T) => string;
	detailOf?: (item: T) => string | null | undefined;
	idOnlyHint?: string;
};

// Keep the search text separate from the ID that a form can submit.
export function DirectoryIdField<T extends DirectoryItem>({
	directory,
	value,
	onChange,
	label,
	id,
	hideLabel,
	placeholder = "Name or ID",
	required,
	requireMatch,
	disabled,
	invalid,
	inputRef,
	selectedName,
	items = directory.query.data?.items ?? [],
	nameOf = directoryItemName,
	detailOf,
	idOnlyHint,
}: DirectoryIdFieldProps<T>) {
	const prefix = useId();
	const [open, setOpen] = useState(false);
	const [typingId, setTypingId] = useState(false);
	const handleOpen = useCallback((next: boolean) => {
		setOpen(next);
		if (!next) setTypingId(false);
	}, []);
	const { search, term, query, minimumLength, isReady } = directory;
	const selected = value
		? items.find((item) => String(item.id) === value)
		: undefined;
	const name = selectedName ?? (selected && nameOf(selected));
	const numeric = /^\d+$/.test(term);
	const unresolved = requireMatch && value && !name;
	const pending = (!value && !!term) || unresolved;
	const options =
		pending && !numeric && !idOnlyHint && isReady && !query.isError
			? items
			: [];

	function hint() {
		if (!pending || disabled) return null;
		if (unresolved) {
			if (!isReady || query.isLoading) return "Checking ID…";
			if (query.isError) return "Could not verify this ID.";
			return query.data?.unavailable ?? "No matching selection for this ID.";
		}
		if (numeric) return "Enter an ID between 1 and 2147483647.";
		if (idOnlyHint) return idOnlyHint;
		if (!open) return "Select a result or enter an ID.";
		if (term.length < minimumLength)
			return "Type at least two characters, or enter an ID.";
		if (!isReady || query.isLoading) return "Searching…";
		if (query.isError)
			return requireMatch
				? "Lookup failed. Try again."
				: "Lookup unavailable. You can enter an ID.";
		if (query.data?.unavailable) return query.data.unavailable;
		if (!options.length) return "No matches found.";
		if (query.data?.isPartial)
			return "More matches available. Refine your search.";
		return null;
	}

	return (
		<DirectoryLookupPopover
			variant="inline"
			idPrefix={prefix}
			label={label}
			inputLabel={label}
			showInputLabel={!hideLabel}
			inputRef={inputRef}
			inputProps={{
				id,
				required,
				"aria-invalid": invalid,
				pattern: pending ? "^$" : undefined,
				title: pending
					? "Select a result or enter an ID."
					: value && name
						? `${name} (#${value})`
						: undefined,
			}}
			disabled={disabled}
			placeholder={idOnlyHint ? "ID" : placeholder}
			helperText={hint()}
			options={options}
			nameOf={nameOf}
			detailOf={detailOf}
			value={value ? (typingId && open ? value : (name ?? value)) : search}
			onOpenChange={handleOpen}
			onChange={(text) => {
				const id = parseDirectoryId(text);
				setTypingId(!!id);
				directory.setSearch(text);
				onChange(id);
			}}
			onSelect={(item) => onChange(String(item.id), item)}
		/>
	);
}

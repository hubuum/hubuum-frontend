"use client";

import type { ReactNode } from "react";
import { DirectoryLookupPopover } from "@/components/directory-lookup-popover";
import type { HubuumClassExpanded } from "@/lib/api/generated/models";

type ClassDirectoryLookupProps = {
	classes: readonly HubuumClassExpanded[];
	disabled?: boolean;
	disabledHint?: string;
	helperText: ReactNode;
	idPrefix: string;
	onChange: (value: string) => void;
	onSelect: (hubuumClass: HubuumClassExpanded) => void;
	value: string;
};

export function ClassDirectoryLookup({
	classes,
	disabled,
	disabledHint,
	helperText,
	idPrefix,
	onChange,
	onSelect,
	value,
}: ClassDirectoryLookupProps) {
	return (
		<DirectoryLookupPopover
			disabled={disabled}
			disabledHint={disabledHint}
			helperText={helperText}
			idPrefix={idPrefix}
			inputLabel="Class name"
			label="Find class"
			onChange={onChange}
			onSelect={onSelect}
			options={classes}
			placeholder="Search class names"
			value={value}
		/>
	);
}

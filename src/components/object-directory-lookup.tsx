"use client";

import type { ReactNode } from "react";
import { DirectoryLookupPopover } from "@/components/directory-lookup-popover";
import type { HubuumObject } from "@/lib/api/generated/models";

type ObjectDirectoryLookupProps = {
	disabled?: boolean;
	disabledHint?: string;
	helperText: ReactNode;
	idPrefix: string;
	inputLabel?: string;
	objects: readonly HubuumObject[];
	onChange: (value: string) => void;
	onSelect: (objectItem: HubuumObject) => void;
	value: string;
	variant?: "inline" | "popover";
};

export function ObjectDirectoryLookup({
	disabled,
	disabledHint,
	helperText,
	idPrefix,
	inputLabel = "Object name or ID",
	objects,
	onChange,
	onSelect,
	value,
	variant,
}: ObjectDirectoryLookupProps) {
	return (
		<DirectoryLookupPopover
			disabled={disabled}
			disabledHint={disabledHint}
			helperText={helperText}
			idPrefix={idPrefix}
			inputLabel={inputLabel}
			label="Find object"
			onChange={onChange}
			onSelect={onSelect}
			options={objects}
			placeholder="Search objects in this class"
			value={value}
			variant={variant}
		/>
	);
}

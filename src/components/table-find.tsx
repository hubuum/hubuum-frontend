"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { normalizeSearchTerm, type SearchScope } from "@/lib/resource-search";
import { updateViewQuery } from "@/lib/view-query";

function IconSearch() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path
				d="M10.5 4a6.5 6.5 0 1 0 4.03 11.6l4.43 4.44 1.42-1.42-4.44-4.43A6.5 6.5 0 0 0 10.5 4m0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9"
				fill="currentColor"
			/>
		</svg>
	);
}

export function TableFind({
	resource,
	disabled = false,
}: {
	resource: SearchScope;
	disabled?: boolean;
}) {
	const params = useSearchParams();
	const [input, setInput] = useState(params.get("search") ?? "");
	const term = normalizeSearchTerm(input);

	useEffect(() => {
		setInput(disabled ? "" : (params.get("search") ?? ""));
	}, [params, disabled]);

	return (
		<form
			className={
				resource === "objects"
					? "table-filter-form object-page-filter"
					: "table-filter-form"
			}
			onSubmit={(event) => {
				event.preventDefault();
				updateViewQuery({ search: term || null }, "push");
			}}
		>
			<div className="table-filter-field">
				<input
					aria-label={`Find ${resource} on this loaded page`}
					className="table-filter-input"
					value={input}
					onChange={(event) => setInput(event.target.value)}
					placeholder={disabled ? "Unavailable while grouping" : "Find…"}
					disabled={disabled}
				/>
				{term ? (
					<button
						type="button"
						className="ghost table-filter-clear"
						onClick={() => {
							setInput("");
							updateViewQuery({ search: null }, "push");
						}}
						aria-label={`Clear ${resource === "classes" ? "class" : resource.slice(0, -1)} filter`}
					>
						×
					</button>
				) : null}
			</div>
			<button
				type="submit"
				className="ghost icon-button"
				aria-label={`Find ${resource} on this page`}
				disabled={disabled}
			>
				<IconSearch />
			</button>
		</form>
	);
}

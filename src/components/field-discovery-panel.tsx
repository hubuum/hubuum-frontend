"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useId, useState } from "react";
import {
	classFieldInventoryQueryKey,
	DEFAULT_FIELD_DISCOVERY,
	fetchClassFieldInventory,
} from "@/lib/api/field-discovery";
import type {
	ClassFieldInventory,
	FieldSource,
} from "@/lib/api/generated/models";

const SOURCES: Record<FieldSource, string> = {
	data: "Object data",
	shared_computed: "Shared computed",
	personal_computed: "Personal computed",
};

export function FieldDiscoverySummary({
	inventory,
}: {
	inventory?: ClassFieldInventory;
}) {
	if (!inventory) return null;
	return (
		<p className="muted">
			Sampled {inventory.sampled_objects} authorized objects (limit{" "}
			{inventory.effective_sample_limit}, depth {inventory.max_depth}). Counts
			describe this sample, not the whole class.
			{inventory.truncation.length
				? ` Discovery was limited: ${inventory.truncation.map((reason) => reason.replaceAll("_", " ")).join(", ")}.`
				: ""}
		</p>
	);
}

export function FieldDiscoveryPanel({ classId }: { classId: number }) {
	const id = useId();
	const [search, setSearch] = useState("");
	const [source, setSource] = useState("all");
	const [limit, setLimit] = useState("100");
	const [depth, setDepth] = useState("6");
	const [options, setOptions] = useState<{
		limit: number;
		depth: number;
		containers: boolean;
	}>(DEFAULT_FIELD_DISCOVERY);
	const query = useQuery({
		queryKey: classFieldInventoryQueryKey(classId, options),
		queryFn: ({ signal }) => fetchClassFieldInventory(classId, options, signal),
		retry: false,
	});
	const validOptions =
		/^\d+$/.test(limit) &&
		Number(limit) >= 1 &&
		Number(limit) <= 250 &&
		/^\d+$/.test(depth) &&
		Number(depth) <= 32;
	const fields = (query.data?.fields ?? []).filter(
		(field) =>
			(source === "all" || field.source === source) &&
			`${field.field} ${Object.keys(field.types).join(" ")}`
				.toLocaleLowerCase()
				.includes(search.trim().toLocaleLowerCase()),
	);
	return (
		<section
			id="class-field-discovery"
			className="card stack class-discovery"
			aria-labelledby={`${id}-heading`}
		>
			<header className="resource-detail-heading">
				<h2 id={`${id}-heading`}>Discover fields</h2>
				{query.data ? (
					<span role="status">{fields.length} matching fields</span>
				) : null}
			</header>
			<div className="class-discovery-tools">
				<form
					className="class-discovery-controls"
					onSubmit={(event) => {
						event.preventDefault();
						if (!validOptions) return;
						const next = {
							...options,
							limit: Number(limit),
							depth: Number(depth),
						};
						if (next.limit === options.limit && next.depth === options.depth)
							void query.refetch();
						else setOptions(next);
					}}
				>
					<label className="control-field">
						<span>Sample limit</span>
						<input
							type="number"
							min={1}
							max={250}
							step={1}
							value={limit}
							onChange={(event) => setLimit(event.target.value)}
							required
						/>
					</label>
					<label className="control-field">
						<span>Discovery depth</span>
						<input
							type="number"
							min={0}
							max={32}
							step={1}
							value={depth}
							onChange={(event) => setDepth(event.target.value)}
							required
						/>
					</label>
					<button type="submit" disabled={!validOptions || query.isFetching}>
						{query.isFetching ? "Discovering fields…" : "Refresh fields"}
					</button>
					<Link
						className="link-chip"
						href={`/classes/${classId}/schema?step=schema`}
					>
						Suggest a schema
					</Link>
				</form>

				<div className="class-discovery-controls">
					<label className="control-field">
						<span>Search discovered fields</span>
						<input
							type="search"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
							placeholder="Field name or type"
						/>
					</label>
					<label className="control-field">
						<span>Field source</span>
						<select
							value={source}
							onChange={(event) => setSource(event.target.value)}
						>
							<option value="all">All sources</option>
							{Object.entries(SOURCES).map(([value, label]) => (
								<option key={value} value={value}>
									{label}
								</option>
							))}
						</select>
					</label>
				</div>
			</div>
			<FieldDiscoverySummary inventory={query.data} />
			{query.error ? (
				<p role="alert" className="error-banner">
					{query.error.message}
				</p>
			) : null}
			{query.isLoading ? (
				<p role="status">Discovering fields…</p>
			) : query.data ? (
				fields.length ? (
					<section
						className="table-wrap class-discovery-results"
						aria-label="Discovered fields"
						// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable tables need keyboard access.
						tabIndex={0}
					>
						<table>
							<caption className="sr-only">
								Observed fields and bounded value previews
							</caption>
							<thead>
								<tr>
									<th scope="col">Field</th>
									<th scope="col">Source</th>
									<th scope="col">Types and occurrences</th>
									<th scope="col">Objects</th>
									<th scope="col">Example preview</th>
								</tr>
							</thead>
							<tbody>
								{fields.map((field) => (
									<tr key={`${field.source}:${JSON.stringify(field.path)}`}>
										<td>
											<code>{field.field}</code>
											<details>
												<summary>Structured path</summary>
												<pre>{JSON.stringify(field.path, null, 2)}</pre>
											</details>
										</td>
										<td>{SOURCES[field.source]}</td>
										<td>
											{Object.entries(field.types)
												.map(([type, count]) => `${type}: ${count}`)
												.join(", ") || "No values"}
											{field.error_count ? (
												<p>{field.error_count} evaluation errors</p>
											) : null}
										</td>
										<td>
											{field.object_count} / {query.data.sampled_objects}
											<br />
											<small>{field.observation_count} occurrences</small>
										</td>
										<td>
											<code>{field.example ?? "No preview"}</code>
											{field.example_truncated ? (
												<small> (truncated)</small>
											) : null}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</section>
				) : (
					<p>No fields match. Adjust the search, source, or sample bounds.</p>
				)
			) : null}
		</section>
	);
}

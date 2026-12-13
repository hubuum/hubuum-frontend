"use client";

import { createPortal } from "react-dom";
import { useQueries } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { CreateModal } from "@/components/create-modal";
import { TableExportMenu } from "@/components/table-export-menu";
import type { HubuumObject } from "@/lib/api/generated/models";
import { neighbors } from "@/lib/api/inventory";
import {
	type ComparisonRow,
	compareObjects,
	differs,
} from "@/lib/inventory-fields";
import { destination, objectResource } from "@/lib/investigation";

export function ObjectComparison({
	objects,
	close,
}: {
	objects: HubuumObject[];
	close: () => void;
}) {
	const [reference, setReference] = useState(objects[0].id);
	const [differences, setDifferences] = useState(true);
	const [hide, setHide] = useState(true);
	const [connections, setConnections] = useState(false);
	const ordered = useMemo(
		() =>
			[...objects].sort(
				(a, b) => Number(b.id === reference) - Number(a.id === reference),
			),
		[objects, reference],
	);
	const comparison = useMemo(() => compareObjects(ordered), [ordered]);
	const adjacent = useQueries({
		queries: ordered.map((item) => {
			const scope = objectResource(item);
			return {
				queryKey: ["connections", scope, false],
				queryFn: ({ signal }: { signal: AbortSignal }) =>
					neighbors(scope, signal),
				enabled: connections,
				retry: false,
				gcTime: 0,
			};
		}),
	});
	const rows = comparison.rows.filter(
		(row) => (!hide || !row.volatile) && (!differences || differs(row)),
	);
	const ready = adjacent.every((query) => query.isSuccess);
	if (connections && ready) {
		const targets = new Map(
			adjacent.flatMap((query) =>
				query.data.items.map(
					(step) => [destination(step.resource), step.name] as const,
				),
			),
		);
		for (const [id, name] of targets) {
			const row = {
				id,
				label: `Connected · ${name} (${id})`,
				volatile: false,
				values: adjacent.map((query) =>
					query.data.items.some((step) => destination(step.resource) === id)
						? "Yes"
						: query.data.partial
							? "Unknown"
							: "No",
				),
			};
			if (!differences || differs(row)) rows.push(row);
		}
	}
	const headers = ordered.map((item) => `${item.name} (#${item.id})`);
	return createPortal(
		<CreateModal
			open
			title={`Compare ${ordered.length} objects`}
			onClose={close}
			panelClassName="compare-dialog"
		>
			<div className="stack">
				<div className="investigation-actions">
					<label>
						Reference
						<select
							value={reference}
							onChange={(event) => setReference(Number(event.target.value))}
						>
							{ordered.map((item, i) => (
								<option value={item.id} key={item.id}>
									{headers[i]}
								</option>
							))}
						</select>
					</label>
					<label className="control-check">
						<input
							type="checkbox"
							checked={differences}
							onChange={(event) => setDifferences(event.target.checked)}
						/>
						Differences only
					</label>
					<label className="control-check">
						<input
							type="checkbox"
							checked={hide}
							onChange={(event) => setHide(event.target.checked)}
						/>
						Hide volatile fields
					</label>
					<label className="control-check">
						<input
							type="checkbox"
							checked={connections}
							onChange={(event) => setConnections(event.target.checked)}
						/>
						Compare connections
					</label>
					<TableExportMenu<ComparisonRow>
						view={{
							id: "comparison",
							fileName: "object-comparison",
							sheetName: "Comparison",
							rows,
							columns: [
								{
									key: "field",
									label: "Property",
									getValue: (row) => row.label,
								},
								...ordered.map((item, i) => ({
									key: String(item.id),
									label: headers[i],
									getValue: (row: ComparisonRow) =>
										row.values[i] === undefined
											? "Missing"
											: JSON.stringify(row.values[i]),
								})),
							],
						}}
						disabled={connections && !ready}
					/>
				</div>
				{comparison.truncated ? (
					<p role="status">
						Large or deep objects may be incomplete. Showing up to 200 fields
						per object and 8 levels.
					</p>
				) : null}
				{connections && !ready ? (
					<p role="status">
						{adjacent.some((query) => query.isError)
							? "Could not compare all connections. No connection rows are shown."
							: "Loading connections…"}
					</p>
				) : null}
				{connections && adjacent.some((query) => query.data?.partial) ? (
					<p role="status">
						Connections are limited to 50 per object. Unseen connections are
						marked unknown.
					</p>
				) : null}
				<div className="comparison-scroll">
					<table aria-label="Object comparison">
						<thead>
							<tr>
								<th>Property</th>
								{headers.map((header, i) => (
									<th key={header}>
										{header}
										{i === 0 ? " · Reference" : ""}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{rows.map((row) => (
								<tr key={row.id}>
									<th scope="row">{row.label}</th>
									{row.values.map((value, i) => (
										<td
											key={ordered[i].id}
											data-different={
												JSON.stringify(value) !== JSON.stringify(row.values[0])
											}
										>
											{value === undefined ? (
												<em>Missing</em>
											) : (
												JSON.stringify(value)
											)}
										</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
				{!rows.length ? <p>No differences in the included fields.</p> : null}
			</div>
		</CreateModal>,
		document.body,
	);
}

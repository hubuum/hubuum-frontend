"use client";
import { useState } from "react";
import Link from "next/link";
import { skipToken, useQuery } from "@tanstack/react-query";
import { SecurityDirectoryField } from "@/components/security-directory-field";
import { fetchEffectiveAccess } from "@/lib/api/admin-security";
import type { SecurityTarget } from "@/lib/api/security-directory";
import { formatScopedGroupName } from "@/lib/identity-scopes";

export function EffectiveAccessInspector() {
	const [collection, setCollection] = useState<SecurityTarget | null>(null);
	const [kind, setKind] = useState<"principal" | "group">("principal");
	const [subject, setSubject] = useState<SecurityTarget | null>(null);
	const [selection, setSelection] = useState<{
		collection: SecurityTarget;
		kind: "principal" | "group";
		subject: SecurityTarget;
	}>();
	const query = useQuery({
		queryKey: [
			"admin-effective-access",
			selection?.collection.id,
			selection?.kind,
			selection?.subject.id,
		],
		queryFn: selection
			? () =>
					fetchEffectiveAccess(
						selection.collection.id,
						selection.kind,
						selection.subject.id,
					)
			: skipToken,
	});
	return (
		<section className="card stack" aria-label="Effective permissions">
			<h3>Effective permissions</h3>
			<p className="muted">
				Inspect direct and inherited grants for a principal or group on a
				collection.
			</p>
			<form
				className="security-inspect security-inspect--permissions"
				onSubmit={(e) => {
					e.preventDefault();
					if (collection && subject)
						setSelection({ collection, kind, subject });
				}}
			>
				<SecurityDirectoryField
					kind="collection"
					value={collection}
					onChange={setCollection}
				/>
				<label className="control-field">
					<span>Permission subject</span>
					<select
						value={kind}
						onChange={(e) => {
							setKind(e.target.value === "group" ? "group" : "principal");
							setSubject(null);
							setSelection(undefined);
						}}
					>
						<option value="principal">Principal</option>
						<option value="group">Group</option>
					</select>
				</label>
				<SecurityDirectoryField
					key={kind}
					kind={kind}
					value={subject}
					onChange={setSubject}
				/>
				<button type="submit" disabled={!collection || !subject}>
					Inspect permissions
				</button>
			</form>
			{query.isFetching ? <p role="status">Loading permissions…</p> : null}
			{query.isError ? <p role="alert">{query.error.message}</p> : null}
			{selection && query.data ? (
				<>
					<p>
						Collection{" "}
						{selection.collection.name ?? `#${selection.collection.id}`} ·{" "}
						{selection.kind}{" "}
						{selection.subject.name ?? `#${selection.subject.id}`}
					</p>
					{!query.data.length ? (
						<p>No effective collection grants.</p>
					) : (
						<section
							className="table-wrap"
							aria-label="Effective permission grants"
							// biome-ignore lint/a11y/noNoninteractiveTabindex: Scrollable tables need keyboard access.
							tabIndex={0}
						>
							<table>
								<thead>
									<tr>
										<th>Group</th>
										<th>Source collection</th>
										<th>Inheritance</th>
										<th>Permissions</th>
									</tr>
								</thead>
								<tbody>
									{query.data.map((entry) => (
										<tr
											key={`${entry.source_collection.id}-${entry.group.id}-${entry.permission.id}`}
										>
											<td>
												{formatScopedGroupName(entry.group)} (#{entry.group.id})
											</td>
											<td>
												<Link
													href={`/collections/${entry.source_collection.id}`}
												>
													{entry.source_collection.name}
												</Link>
											</td>
											<td>
												{entry.inherited
													? `Inherited · depth ${entry.depth}`
													: "Direct"}
											</td>
											<td>
												{Object.entries(entry.permission)
													.filter(
														([key, value]) =>
															key.startsWith("has_") && value === true,
													)
													.map(([key]) => key.slice(4).replaceAll("_", " "))
													.join(", ") || "None"}
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</section>
					)}
				</>
			) : null}
		</section>
	);
}

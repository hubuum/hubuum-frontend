"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { PeekButton, SaveInvestigation } from "@/components/investigations";
import { TablePagination } from "@/components/table-pagination";
import { fetchRelatedGraph } from "@/lib/api/related-graph";
import { MAX_TRAIL, parseDestination, trailHref } from "@/lib/investigation";
import {
	findGraphPaths,
	graphGapPath,
	graphResourceHref,
	MAX_GRAPH_NODES,
	type GraphScope,
} from "@/lib/related-graph";
import styles from "./neighborhood-graph.module.css";

export function NeighborhoodGraph({ scope }: { scope: GraphScope }) {
	const [expanded, setExpanded] = useState(false);
	const [depth, setDepth] = useState("2");
	const config = useQuery({
		queryKey: ["client-config", "pagination"],
		queryFn: async () => {
			// Share the configuration helper through an async chunk across routes.
			const { fetchClientPaginationConfig } = await import(
				"@/lib/api/client-config"
			);
			return fetchClientPaginationConfig();
		},
		staleTime: Number.POSITIVE_INFINITY,
		retry: false,
	});
	const maximum = Math.min(MAX_GRAPH_NODES, config.data?.max_page_limit ?? 250);
	const [limit, setLimit] = useState<number | null>(null);
	const [includeSameClass, setIncludeSameClass] = useState(false);
	const [requested, setRequested] = useState({
		depth: 2,
		limit: null as number | null,
		includeSameClass: false,
	});
	const bounds = {
		...requested,
		limit: Math.min(requested.limit ?? 250, maximum),
	};
	const [selectedId, setSelectedId] = useState<number | null>(null);
	const [startId, setStartId] = useState<number | null>(null);
	const [endId, setEndId] = useState<number | null>(null);
	const [focusPath, setFocusPath] = useState(true);
	const [zoom, setZoom] = useState(1);
	const [search, setSearch] = useState("");
	const [nodePage, setNodePage] = useState(0);
	const [edgePage, setEdgePage] = useState(0);
	const pathfinderRef = useRef<HTMLDetailsElement>(null);
	const viewportRef = useRef<HTMLElement>(null);
	const query = useQuery({
		queryKey: ["neighborhood-graph", scope, bounds],
		queryFn: ({ signal }) => fetchRelatedGraph(scope, bounds, signal),
		enabled: !config.isPending,
		retry: false,
	});
	const graph = query.data;
	const selected =
		graph?.nodes.find((node) => node.id === selectedId) ??
		graph?.nodes.find((node) => node.id === graph.rootId);
	const nodesById = new Map(graph?.nodes.map((node) => [node.id, node]));
	const start = startId ?? graph?.rootId;
	const paths = useMemo(
		() =>
			graph && start && endId ? findGraphPaths(graph, start, endId) : null,
		[graph, start, endId],
	);
	const pathTrail = paths?.route.flatMap((id) => {
		const resource = parseDestination(nodesById.get(id)?.href ?? "");
		return resource ? [{ resource }] : [];
	});
	const selectedResource = selected && parseDestination(selected.href);
	const matchingNodes =
		graph?.nodes.filter((node) =>
			`${node.name} #${node.id}`
				.toLocaleLowerCase()
				.includes(search.toLocaleLowerCase()),
		) ?? [];
	const visibleNodes = matchingNodes.slice(nodePage * 50, (nodePage + 1) * 50);
	function focusNode(id: number) {
		setSelectedId(id);
		setZoom(1);
		requestAnimationFrame(() => {
			const node = viewportRef.current?.querySelector<HTMLButtonElement>(
				`[data-node-id="${id}"]`,
			);
			node?.focus({ preventScroll: true });
			node?.scrollIntoView({
				block: "center",
				inline: "center",
				behavior: "auto",
			});
		});
	}
	return (
		<section
			className={styles.workspace}
			data-expanded={expanded}
			aria-label="Neighborhood graph"
		>
			<header className={styles.heading}>
				<h1>
					{scope.type === "class" ? "Class" : "Object"} neighborhood graph
				</h1>
				<Link href={graphResourceHref(scope)}>Back to {scope.type}</Link>
				{graph && !query.isError && (
					<button
						type="button"
						className="ghost"
						aria-pressed={expanded}
						onClick={() => setExpanded(!expanded)}
					>
						{expanded ? "Show graph settings" : "Expand diagram"}
					</button>
				)}
			</header>
			<form
				hidden={expanded && Boolean(graph) && !query.isError}
				className={`${styles.bounds} ${styles.controls}`}
				onSubmit={(event) => {
					event.preventDefault();
					const next = {
						depth: Number(depth),
						limit: Math.min(limit ?? 250, maximum),
						includeSameClass,
					};
					setNodePage(0);
					setEdgePage(0);
					setSelectedId(null);
					setStartId(null);
					setEndId(null);
					if (
						next.depth === bounds.depth &&
						next.limit === bounds.limit &&
						next.includeSameClass === bounds.includeSameClass
					)
						void query.refetch();
					else setRequested(next);
				}}
			>
				<label className={styles.boundField}>
					Maximum depth
					<input
						type="number"
						min="1"
						max="10"
						required
						value={depth}
						onChange={(event) => setDepth(event.target.value)}
					/>
				</label>
				<label className={styles.boundField}>
					Maximum related nodes
					<select
						value={Math.min(limit ?? 250, maximum)}
						onChange={(event) => setLimit(Number(event.target.value))}
					>
						{[
							...new Set([
								25,
								50,
								100,
								250,
								500,
								1000,
								MAX_GRAPH_NODES,
								maximum,
							]),
						]
							.filter((value) => value <= maximum)
							.sort((a, b) => a - b)
							.map((value) => (
								<option key={value} value={value}>
									{value}
								</option>
							))}
					</select>
				</label>
				{scope.type === "object" ? (
					<label className={styles.includePeers}>
						<input
							type="checkbox"
							checked={includeSameClass}
							onChange={(event) => setIncludeSameClass(event.target.checked)}
						/>
						<span>Include objects of the same class</span>
					</label>
				) : null}
				<button type="submit" disabled={query.isFetching}>
					Load graph
				</button>
				<details className="muted">
					<summary>Graph limits</summary>
					This server allows up to {maximum} related nodes. Reduce the depth
					{scope.type === "object" ? " or exclude same-class objects" : ""} to
					stay within the limit. Columns show distance from the root. Solid
					lines show direct relations.
				</details>
			</form>
			{query.isFetching ? <p role="status">Loading neighborhood…</p> : null}
			{query.isError ? (
				<p role="alert" className="error-banner">
					{query.error.message}
				</p>
			) : null}
			{graph && !query.isError ? (
				<>
					<p role="status" className={styles.stats}>
						<span>
							{graph.nodes.length} nodes, including the root ·{" "}
							{graph.edges.length} direct relations · maximum depth{" "}
							{bounds.depth}
						</span>
						{graph.gaps.length > 0 ? (
							<span className={styles.legend}>
								Dotted lines pass through hidden nodes
							</span>
						) : null}
					</p>
					<div className={styles.toolbar}>
						<details ref={pathfinderRef} className={styles.pathfinder}>
							<summary>Pathfinder</summary>
							<p>
								Pathfinder follows direct relations in either direction and
								skips hidden nodes.
							</p>
							<div className={styles.controls}>
								<label>
									From node
									<select
										value={start}
										onChange={(event) => setStartId(Number(event.target.value))}
									>
										{graph.nodes.map((node) => (
											<option key={node.id} value={node.id}>
												{node.name} (#{node.id})
											</option>
										))}
									</select>
								</label>
								<label>
									To node
									<select
										value={endId ?? ""}
										onChange={(event) =>
											setEndId(Number(event.target.value) || null)
										}
									>
										<option value="">Choose a node</option>
										{graph.nodes.map((node) => (
											<option key={node.id} value={node.id}>
												{node.name} (#{node.id})
											</option>
										))}
									</select>
								</label>
								<label>
									<input
										type="checkbox"
										checked={focusPath}
										onChange={(event) => setFocusPath(event.target.checked)}
									/>
									Focus on paths
								</label>
								{endId ? (
									<button
										type="button"
										className="ghost"
										onClick={() => setEndId(null)}
									>
										Clear path
									</button>
								) : null}
							</div>
							{paths && pathTrail ? (
								<div className="investigation-actions">
									<strong>{paths.route.length - 1} hops</strong>
									{paths.route.map((id, i) => (
										<button
											type="button"
											className="ghost"
											key={id}
											onClick={() => focusNode(id)}
										>
											{i ? "→ " : ""}
											{nodesById.get(id)?.name}
										</button>
									))}
									{pathTrail.length <= MAX_TRAIL ? (
										<SaveInvestigation
											kind="trail"
											href={trailHref(pathTrail)}
										/>
									) : null}
									{paths.nodes.size > paths.route.length ? (
										<p>
											One route is shown here. The diagram highlights all
											equally short paths.
										</p>
									) : null}
								</div>
							) : endId ? (
								<p role="status">
									No route connects these nodes using only visible relations.{" "}
									{graph.gaps.length > 0 &&
									scope.type === "object" &&
									!bounds.includeSameClass
										? "Try including objects of the same class and reload the graph."
										: "Try increasing the depth or node limit."}
								</p>
							) : null}
						</details>
						<div className={`${styles.controls} ${styles.zoom}`}>
							<button
								type="button"
								className="ghost"
								aria-label="Zoom out"
								disabled={zoom <= 0.1}
								onClick={() => setZoom(Math.max(0.1, zoom - 0.1))}
							>
								<span>Zoom out</span>
								<span aria-hidden="true">−</span>
							</button>
							<output aria-label="Graph zoom">{Math.round(zoom * 100)}%</output>
							<button
								type="button"
								className="ghost"
								aria-label="Zoom in"
								disabled={zoom >= 2}
								onClick={() => setZoom(Math.min(2, zoom + 0.1))}
							>
								<span>Zoom in</span>
								<span aria-hidden="true">+</span>
							</button>
							<button
								type="button"
								className="ghost"
								onClick={() =>
									setZoom(
										Math.min(
											1,
											(viewportRef.current?.clientWidth ?? graph.width) /
												graph.width,
										),
									)
								}
							>
								Fit width
							</button>
							<button
								type="button"
								className="ghost"
								onClick={() => {
									setZoom(1);
									if (selected) focusNode(selected.id);
								}}
							>
								Actual size
							</button>
						</div>
						<p className="muted" id="graph-keyboard-help">
							<kbd>↑ ↓</kbd> to inspect · <kbd>Home</kbd> / <kbd>End</kbd> to
							jump · <kbd>Tab</kbd> to leave
						</p>
					</div>
					<section
						className={styles.viewport}
						aria-label="Neighborhood diagram"
						aria-describedby="graph-keyboard-help"
						ref={viewportRef}
						// biome-ignore lint/a11y/noNoninteractiveTabindex: The scrollable diagram needs keyboard access.
						tabIndex={0}
						onKeyDownCapture={(event) => {
							if (event.altKey || event.ctrlKey || event.metaKey) return;
							if (
								event.target instanceof HTMLButtonElement &&
								event.target.hasAttribute("data-node-id")
							) {
								const nodeId = Number(event.target.dataset.nodeId);
								const index = graph.nodes.findIndex(
									(node) => node.id === nodeId,
								);
								const destination =
									event.key === "Home"
										? 0
										: event.key === "End"
											? graph.nodes.length - 1
											: event.key === "ArrowUp"
												? Math.max(0, index - 1)
												: event.key === "ArrowDown"
													? Math.min(graph.nodes.length - 1, index + 1)
													: null;
								if (destination !== null) {
									event.preventDefault();
									event.stopPropagation();
									focusNode(graph.nodes[destination].id);
									return;
								}
							}
							if (
								["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
									event.key,
								)
							)
								event.stopPropagation();
						}}
					>
						<div
							className={styles.scaledCanvas}
							style={{ width: graph.width * zoom, height: graph.height * zoom }}
						>
							<div
								className={styles.canvas}
								style={{
									width: graph.width,
									height: graph.height,
									transform: `scale(${zoom})`,
									transformOrigin: "top left",
								}}
							>
								<svg
									className={styles.edges}
									width={graph.width}
									height={graph.height}
									aria-hidden="true"
								>
									{graph.gaps.map((gap) => {
										const from = nodesById.get(gap.from);
										const to = nodesById.get(gap.to);
										if (!from || !to) return null;
										const incident =
											gap.from === selected?.id || gap.to === selected?.id;
										return (
											<path
												key={gap.to}
												d={graphGapPath(from, to)}
												className={`${styles.edge} ${styles.gap} ${paths ? (focusPath ? styles.dim : "") : incident ? styles.incident : ""}`}
											>
												<title>
													{from.name} → {to.name} via {gap.hiddenCount} hidden{" "}
													{gap.hiddenCount === 1 ? "node" : "nodes"}
												</title>
											</path>
										);
									})}
									{graph.edges.map((edge) => {
										const from = nodesById.get(edge.from);
										const to = nodesById.get(edge.to);
										if (!from || !to) return null;
										return (
											<line
												key={edge.id}
												className={`${styles.edge} ${paths ? (paths.edges.has(edge.id) ? styles.pathEdge : focusPath ? styles.dim : "") : edge.from === selected?.id || edge.to === selected?.id ? styles.incident : ""}`}
												x1={from.x + 106}
												y1={from.y + 30}
												x2={to.x + 106}
												y2={to.y + 30}
											/>
										);
									})}
								</svg>
								{graph.nodes.map((node) => (
									<button
										key={node.id}
										data-node-id={node.id}
										type="button"
										className={`${styles.node} ${paths ? (paths.nodes.has(node.id) ? styles.pathNode : focusPath ? styles.dim : "") : ""}`}
										style={{ left: node.x, top: node.y }}
										aria-label={`Inspect ${node.name} (#${node.id})`}
										aria-pressed={selected?.id === node.id}
										tabIndex={selected?.id === node.id ? 0 : -1}
										onClick={() => setSelectedId(node.id)}
									>
										<span>{node.name}</span>
										<small>
											#{node.id} ·{" "}
											{node.id === graph.rootId
												? "Root"
												: `Depth ${node.path.length - 1}`}
										</small>
									</button>
								))}
							</div>
						</div>
					</section>
					{selected ? (
						<section
							className="card stack"
							aria-label="Selected node"
							aria-live="polite"
						>
							<h2>
								{selected.name} (#{selected.id})
							</h2>
							<p>{selected.description || "No description"}</p>
							<p>
								Shortest path:{" "}
								{selected.path
									.map((id) => nodesById.get(id)?.name ?? `#${id} (hidden)`)
									.join(" → ")}
							</p>
							<div className="investigation-actions">
								<Link href={selected.href}>Open {scope.type}</Link>
								{selectedResource ? (
									<PeekButton
										resource={selectedResource}
										name={selected.name}
									/>
								) : null}

								{selected.id !== graph.rootId ? (
									<Link className="link-chip" href={`${selected.href}/graph`}>
										Explore from here
									</Link>
								) : null}
								<button
									type="button"
									className="ghost"
									onClick={() => setStartId(selected.id)}
								>
									Set as start
								</button>
								<button
									type="button"
									className="ghost"
									onClick={() => {
										setEndId(selected.id);
										const details = pathfinderRef.current;
										if (details) {
											details.open = true;
											details.scrollIntoView({ block: "nearest" });
										}
									}}
								>
									Find path here
								</button>
							</div>
						</section>
					) : null}
					<details className="card stack">
						<summary>Nodes ({graph.nodes.length})</summary>
						<label className="control-field">
							<span>Search loaded nodes</span>
							<input
								type="search"
								value={search}
								onChange={(event) => {
									setSearch(event.target.value);
									setNodePage(0);
								}}
								placeholder="Name or ID"
							/>
						</label>
						<div className="table-wrap">
							<table>
								<caption>Neighborhood nodes</caption>
								<thead>
									<tr>
										<th>Node</th>
										<th>Distance</th>
										<th>Shortest path (IDs)</th>
										<th>Inspect</th>
									</tr>
								</thead>
								<tbody>
									{visibleNodes.map((node) => (
										<tr key={node.id}>
											<td>
												<Link href={node.href}>
													{node.name} (#{node.id})
												</Link>
											</td>
											<td>{node.path.length - 1}</td>
											<td>{node.path.join(" → ")}</td>
											<td>
												<button
													type="button"
													className="ghost"
													onClick={() => focusNode(node.id)}
													aria-label={`Focus ${node.name} in diagram`}
												>
													Focus
												</button>
											</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
						{!matchingNodes.length ? (
							<p>No loaded nodes match this search.</p>
						) : null}
						<TablePagination
							hasNextPage={(nodePage + 1) * 50 < matchingNodes.length}
							hasPrevPage={nodePage > 0}
							onNextPage={() => setNodePage(nodePage + 1)}
							onPrevPage={() => setNodePage(nodePage - 1)}
							onFirstPage={() => setNodePage(0)}
							currentCount={visibleNodes.length}
							totalCount={matchingNodes.length}
						/>
					</details>
					<details className="card stack">
						<summary>Direct relations ({graph.edges.length})</summary>
						<p>From and To show the stored relation direction.</p>
						<section
							className="table-wrap"
							aria-label="Direct neighborhood relations"
							// biome-ignore lint/a11y/noNoninteractiveTabindex: The scrollable table has no interactive cells.
							tabIndex={0}
						>
							<table>
								<caption>Direct neighborhood relations</caption>
								<thead>
									<tr>
										<th>Relation ID</th>
										<th>From</th>
										<th>To</th>
									</tr>
								</thead>
								<tbody>
									{graph.edges
										.slice(edgePage * 50, (edgePage + 1) * 50)
										.map((edge) => (
											<tr key={edge.id}>
												<td>{edge.id}</td>
												<td>
													{nodesById.get(edge.from)?.name} (#{edge.from})
												</td>
												<td>
													{nodesById.get(edge.to)?.name} (#{edge.to})
												</td>
											</tr>
										))}
								</tbody>
							</table>
						</section>
						<TablePagination
							hasNextPage={(edgePage + 1) * 50 < graph.edges.length}
							hasPrevPage={edgePage > 0}
							onNextPage={() => setEdgePage(edgePage + 1)}
							onPrevPage={() => setEdgePage(edgePage - 1)}
							onFirstPage={() => setEdgePage(0)}
							currentCount={
								graph.edges.slice(edgePage * 50, (edgePage + 1) * 50).length
							}
							totalCount={graph.edges.length}
						/>
					</details>
				</>
			) : null}
		</section>
	);
}

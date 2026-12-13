import type {
	RelatedClassGraph,
	RelatedObjectGraph,
} from "@/lib/api/generated/models";

export type GraphScope =
	| { type: "class"; classId: number }
	| { type: "object"; classId: number; objectId: number };
export const MAX_GRAPH_NODES = 2000;
export type GraphBounds = {
	depth: number;
	limit: number;
	includeSameClass?: boolean;
};
export type GraphNode = {
	id: number;
	name: string;
	description: string;
	href: string;
	path: number[];
	x: number;
	y: number;
};
export type GraphEdge = { id: number; from: number; to: number };
type GraphGap = { from: number; to: number; hiddenCount: number };
export type NeighborhoodGraph = {
	nodes: GraphNode[];
	edges: GraphEdge[];
	gaps: GraphGap[];
	width: number;
	height: number;
	rootId: number;
};

export function graphResourceHref(scope: GraphScope) {
	return scope.type === "class"
		? `/classes/${scope.classId}`
		: `/objects/${scope.classId}/${scope.objectId}`;
}

export function validateGraphBounds(bounds: GraphBounds) {
	if (
		!Number.isSafeInteger(bounds.depth) ||
		bounds.depth < 1 ||
		bounds.depth > 10 ||
		!Number.isSafeInteger(bounds.limit) ||
		bounds.limit < 1 ||
		bounds.limit > MAX_GRAPH_NODES
	)
		throw new Error(
			`Choose a depth from 1 to 10 and a related-node limit from 1 to ${MAX_GRAPH_NODES}.`,
		);
}

/** Deduplicate alternate paths, then lay out nodes by shortest distance from the root. */
export function layoutRelatedGraph(
	graph: RelatedClassGraph | RelatedObjectGraph,
	scope: GraphScope,
	bounds: GraphBounds,
): NeighborhoodGraph {
	validateGraphBounds(bounds);
	const rootId = scope.type === "class" ? scope.classId : scope.objectId;
	const resources = "classes" in graph ? graph.classes : graph.objects;
	if (
		!Array.isArray(resources) ||
		resources.length > bounds.limit + 1 ||
		!Array.isArray(graph.relations)
	)
		throw new Error(
			"Invalid or oversized neighborhood graph. Reduce the depth or node limit.",
		);
	if (graph.relations.length > 5000)
		throw new Error(
			"This neighborhood has more than 5,000 direct relations. Reduce the depth or node limit.",
		);
	const nodesById = new Map<number, GraphNode>();
	for (const item of resources) {
		if (
			!item ||
			!Number.isSafeInteger(item.id) ||
			item.id < 1 ||
			typeof item.name !== "string" ||
			typeof item.description !== "string" ||
			!Array.isArray(item.path) ||
			!item.path.length ||
			item.path.length > bounds.depth + 1 ||
			item.path[0] !== rootId ||
			item.path.at(-1) !== item.id ||
			!item.path.every((id) => Number.isSafeInteger(id) && id > 0)
		)
			throw new Error("Invalid neighborhood node or path.");
		if (
			scope.type === "object" &&
			(!("hubuum_class_id" in item) ||
				!Number.isSafeInteger(item.hubuum_class_id) ||
				item.hubuum_class_id < 1)
		)
			throw new Error("Invalid object class in neighborhood graph.");
		const previous = nodesById.get(item.id);
		if (!previous || item.path.length < previous.path.length)
			nodesById.set(item.id, {
				id: item.id,
				name: item.name,
				description: item.description,
				path: item.path,
				href:
					scope.type === "class"
						? `/classes/${item.id}`
						: `/objects/${"hubuum_class_id" in item ? item.hubuum_class_id : scope.classId}/${item.id}`,
				x: 0,
				y: 0,
			});
	}
	if (!nodesById.has(rootId))
		throw new Error("The neighborhood graph is missing its root.");
	const edgesById = new Map<number, GraphEdge>();
	for (const relation of graph.relations) {
		const from =
			"from_hubuum_class_id" in relation
				? relation.from_hubuum_class_id
				: relation.from_hubuum_object_id;
		const to =
			"to_hubuum_class_id" in relation
				? relation.to_hubuum_class_id
				: relation.to_hubuum_object_id;
		if (
			!Number.isSafeInteger(relation.id) ||
			relation.id < 1 ||
			!nodesById.has(from) ||
			!nodesById.has(to)
		)
			throw new Error("Invalid direct relation in neighborhood graph.");
		edgesById.set(relation.id, { id: relation.id, from, to });
	}
	const nodes = [...nodesById.values()].sort(
		(a, b) =>
			a.path.length - b.path.length ||
			a.name.localeCompare(b.name) ||
			a.id - b.id,
	);
	// A shortest path can cross excluded nodes. Keep these spans separate from
	// relations so neither counts nor Pathfinder treat them as single hops.
	const gaps: GraphGap[] = [];
	for (const { id, path } of nodes) {
		if (path.length < 3) continue;
		let previous = path.length - 2;
		while (previous > 0 && !nodesById.has(path[previous])) previous--;
		const hiddenCount = path.length - 2 - previous;
		if (hiddenCount > 0 && path[previous] !== id)
			gaps.push({ from: path[previous], to: id, hiddenCount });
	}
	// Wrap crowded depth groups so hundreds of neighbors do not form one tall column.
	let x = 24;
	for (let depth = 0; depth <= bounds.depth; depth++) {
		const level = nodes.filter((node) => node.path.length - 1 === depth);
		level.forEach((node, index) => {
			node.x = x + Math.floor(index / 12) * 260;
			node.y = 32 + (index % 12) * 84;
		});
		x += Math.max(1, Math.ceil(level.length / 12)) * 260;
	}
	return {
		nodes,
		edges: [...edgesById.values()],
		gaps,
		rootId,
		width: Math.max(520, ...nodes.map((node) => node.x + 236)),
		height: Math.max(180, ...nodes.map((node) => node.y + 88)),
	};
}

/** Route through the 48px column and 24px row gutters, clear of unrelated nodes. */
export function graphGapPath(from: GraphNode, to: GraphNode) {
	const x = from.x + 212;
	const y = from.y + (to.y > from.y ? 45 : 15);
	const lane = to.y + (to.y < from.y ? 72 : -12);
	const endY = to.y + (to.y < from.y ? 45 : 15);
	return [
		`M ${x} ${y}`,
		`C ${x + 24} ${y} ${x + 12} ${lane} ${x + 36} ${lane}`,
		`H ${to.x - 36}`,
		`C ${to.x - 12} ${lane} ${to.x - 24} ${endY} ${to.x} ${endY}`,
	].join(" ");
}

// The server can omit intermediates. Only walk direct edges with both endpoints loaded.
export function findGraphPaths(
	graph: NeighborhoodGraph,
	start: number,
	end: number,
) {
	const adjacent = new Map(
		graph.nodes.map((node) => [node.id, [] as number[]]),
	);
	for (const { from, to } of graph.edges) {
		adjacent.get(from)?.push(to);
		adjacent.get(to)?.push(from);
	}
	function distances(source: number) {
		const distance = new Map([[source, 0]]);
		const queue = [source];
		for (const id of queue) {
			for (const next of adjacent.get(id) ?? []) {
				if (distance.has(next)) continue;
				distance.set(next, (distance.get(id) ?? 0) + 1);
				queue.push(next);
			}
		}
		return distance;
	}
	if (!adjacent.has(start) || !adjacent.has(end)) return null;
	const from = distances(start);
	const length = from.get(end);
	if (length === undefined) return null;
	const to = distances(end);
	const nodes = new Set<number>();
	const edges = new Set<number>();
	const route = [start];
	for (const [id, distance] of from) {
		if (distance + (to.get(id) ?? Infinity) === length) nodes.add(id);
	}
	for (const edge of graph.edges) {
		if (
			nodes.has(edge.from) &&
			nodes.has(edge.to) &&
			from.get(edge.from) !== from.get(edge.to)
		)
			edges.add(edge.id);
	}
	for (let i = 0; i < length; i++) {
		const next = adjacent
			.get(route[i])
			?.find((id) => nodes.has(id) && from.get(id) === i + 1);
		if (next === undefined) return null;
		route.push(next);
	}
	return { nodes, edges, route };
}

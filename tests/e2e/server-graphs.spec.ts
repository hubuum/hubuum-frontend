import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test } from "@playwright/test";

const api = "/_hubuum-bff/hubuum/api/v1";
const nodes = [
	{ id: 1, name: "Root class", description: "Root description", path: [1] },
	{
		id: 2,
		name: "Related class",
		description: "Related description",
		path: [1, 2],
	},
];
test.use({ trace: "off", screenshot: "off", video: "off" });
test.beforeEach(async ({ page }) => {
	test.skip(
		!process.env.E2E_PASSWORD,
		"Requires disposable authenticated backend",
	);
	await page.goto("/login");
	expect(
		(
			await page.request.post("/_hubuum-bff/auth/login", {
				headers: { Origin: new URL(page.url()).origin },
				data: {
					username: process.env.E2E_USERNAME ?? "admin",
					password: process.env.E2E_PASSWORD,
					identity_scope: "local",
				},
			})
		).status(),
	).toBe(200);
});

test("bounded graph controls, keyboard inspection, tables and mobile accessibility", async ({
	page,
}) => {
	const requests: URL[] = [];
	await page.route(`**${api}/classes/1/related/graph?**`, (route) => {
		const url = new URL(route.request().url());
		requests.push(url);
		return route.fulfill({
			json: {
				classes: nodes,
				relations: [{ id: 5, from_hubuum_class_id: 1, to_hubuum_class_id: 2 }],
			},
		});
	});
	await page.goto("/classes/1/graph");
	await expect(
		page.getByText("2 nodes, including the root", { exact: false }),
	).toBeVisible();
	const related = page.getByRole("button", {
		name: "Inspect Related class (#2)",
		exact: true,
	});
	await related.focus();
	await page.keyboard.press("Enter");
	await expect(related).toHaveAttribute("aria-pressed", "true");
	await expect(
		page.getByRole("region", { name: "Selected node" }),
	).toContainText("Related description");
	await expect(
		page.getByRole("link", { name: "Open class", exact: true }),
	).toHaveAttribute("href", "/classes/2");
	await page.getByText("Direct relations (1)", { exact: true }).click();
	await expect(
		page.getByRole("table", { name: "Direct neighborhood relations" }),
	).toContainText("Related class (#2)");
	await page.getByLabel("Maximum depth").fill("1");
	await page.getByLabel("Maximum related nodes").selectOption("25");
	await page.getByRole("button", { name: "Load graph", exact: true }).click();
	await expect(
		page.getByText("maximum depth 1", { exact: false }),
	).toBeVisible();
	expect(requests.at(-1)?.searchParams.get("depth__lte")).toBe("1");
	expect(requests.at(-1)?.searchParams.get("limit")).toBe("25");
	expect(requests.at(-1)?.searchParams.has("cursor")).toBe(false);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.getByText("Nodes (2)", { exact: true }).click();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
	expect(
		(
			await new AxeBuilder({ page })
				.include("main")
				.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
				.analyze()
		).violations,
	).toEqual([]);
});

test("bound failures stay explicit without an unbounded fallback", async ({
	page,
}) => {
	let requests = 0;
	await page.route(`**${api}/classes/1/related/graph?**`, (route) => {
		requests++;
		return route.fulfill({
			status: 400,
			json: { message: "Graph exceeds requested bound" },
		});
	});
	await page.goto("/classes/1/graph");
	await expect(
		page
			.getByRole("alert")
			.filter({ hasText: "Graph exceeds requested bound" }),
	).toBeVisible();
	await expect(
		page.getByRole("region", { name: "Neighborhood diagram" }),
	).toHaveCount(0);
	const before = requests;
	await page.getByLabel("Maximum depth").fill("1");
	await page.getByRole("button", { name: "Load graph", exact: true }).click();
	await expect.poll(() => requests).toBe(before + 1);
});

test("hidden graph steps bridge the last visible node and stay out of direct relations", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await page.route(`**${api}/classes/1/objects/1/related/graph?*`, (route) => {
		const params = new URL(route.request().url()).searchParams;
		const includePeer = !params.has("class_id__not_equals");
		const objects = [
			{ id: 1, name: "Root", hubuum_class_id: 1, path: [1] },
			{ id: 2, name: "Rack", hubuum_class_id: 2, path: [1, 2] },
			{ id: 3, name: "Room", hubuum_class_id: 3, path: [1, 2, 3] },
		];
		if (includePeer)
			objects.push({
				id: 4,
				name: "Peer",
				hubuum_class_id: 1,
				path: [1, 2, 4],
			});
		if (params.get("depth__lte") === "3")
			objects.push({
				id: 5,
				name: "Target",
				hubuum_class_id: 4,
				path: [1, 2, 4, 5],
			});
		return route.fulfill({
			json: {
				objects: objects.map((object) => ({ ...object, description: "" })),
				relations: objects
					.slice(1)
					.filter(({ id }) => includePeer || id !== 5)
					.map(({ id, path }) => ({
						id,
						from_hubuum_object_id: path.at(-2),
						to_hubuum_object_id: id,
					})),
				class_relations: [],
			},
		});
	});
	await page.goto("/objects/1/1/graph");
	const depth = page.getByLabel("Maximum depth");
	const peers = page.getByRole("checkbox", {
		name: "Include objects of the same class",
	});
	const load = page.getByRole("button", { name: "Load graph" });
	await depth.fill("3");
	await load.click();
	const diagram = page.getByRole("region", { name: "Neighborhood diagram" });
	await expect(diagram.locator("svg path")).toHaveText(
		"Rack → Target via 1 hidden node",
	);
	await expect(
		page.getByText("Direct relations (2)", { exact: true }),
	).toBeVisible();
	await diagram.getByRole("button", { name: "Inspect Target (#5)" }).click();
	await expect(
		page.getByRole("region", { name: "Selected node" }),
	).toContainText("Root → Rack → #4 (hidden) → Target");
	async function expectAligned(...row: Locator[]) {
		const centers = await Promise.all(
			row.map((control) =>
				control.evaluate((element) => {
					const { top, height } = element.getBoundingClientRect();
					return top + height / 2;
				}),
			),
		);
		expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(1);
	}
	const limit = page.getByLabel("Maximum related nodes");
	const zoom = [
		page.getByRole("button", { name: "Zoom out" }),
		page.getByLabel("Graph zoom"),
		page.getByRole("button", { name: "Zoom in" }),
	];
	await expectAligned(depth, limit, peers, load);
	await expectAligned(...zoom);
	await page.setViewportSize({ width: 390, height: 844 });
	await expectAligned(depth, limit);
	await expectAligned(peers, load);
	await expectAligned(...zoom);
	await page.getByRole("button", { name: "Find path here" }).click();
	await expect(page.getByText(/No route connects/)).toBeVisible();
	await page.getByText("Pathfinder", { exact: true }).click();
	await peers.check();
	await load.click();
	await expect(
		page.getByText("Direct relations (4)", { exact: true }),
	).toBeVisible();
	await expect(diagram.locator("svg path")).toHaveCount(0);
	await page.getByText("Pathfinder", { exact: true }).click();
	await page.getByLabel("To node").selectOption("5");
	await expect(page.getByText("3 hops", { exact: true })).toBeVisible();
});

test("large object graphs exclude the root class by default and support zoom, search and paging", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const requests: URL[] = [];
	await page.route(`**${api}/config`, (route) =>
		route.fulfill({
			json: { pagination: { default_page_limit: 100, max_page_limit: 1000 } },
		}),
	);
	await page.route(
		`**${api}/classes/1/objects/223/related/graph?*`,
		(route) => {
			const url = new URL(route.request().url());
			requests.push(url);
			const count = Number(url.searchParams.get("limit")) > 250 ? 400 : 120;
			const objects = [
				{
					id: 223,
					name: "Root object",
					description: "Root",
					hubuum_class_id: 1,
					path: [223],
				},
				...Array.from({ length: count }, (_, index) => ({
					id: 1000 + index,
					name: `Graph node ${index}`,
					description: "Related object",
					hubuum_class_id: 2,
					path: [223, 1000 + index],
				})),
			];
			if (!url.searchParams.has("class_id__not_equals"))
				objects.push({
					id: 900,
					name: "Same class peer",
					description: "Peer",
					hubuum_class_id: 1,
					path: [223, 1000, 900],
				});
			return route.fulfill({
				json: {
					objects,
					relations: objects.slice(1).map((object) => ({
						id: object.id,
						from_hubuum_object_id: object.id === 900 ? 1000 : 223,
						to_hubuum_object_id: object.id,
					})),
					class_relations: [],
				},
			});
		},
	);
	await page.goto("/objects/1/223/graph");
	await expect(
		page.getByText("121 nodes, including the root", { exact: false }),
	).toBeVisible();
	expect(requests.at(-1)?.searchParams.get("class_id__not_equals")).toBe("1");
	await expect(
		page.getByRole("checkbox", { name: "Include objects of the same class" }),
	).not.toBeChecked();
	await expect(
		page.getByRole("button", { name: /Inspect Same class peer/ }),
	).toHaveCount(0);
	await page.getByLabel("Maximum related nodes").selectOption("1000");
	await page.getByRole("button", { name: "Load graph", exact: true }).click();
	await expect(
		page.getByText("401 nodes, including the root", { exact: false }),
	).toBeVisible();
	expect(requests.at(-1)?.searchParams.get("limit")).toBe("1000");
	const diagram = page.getByRole("region", { name: "Neighborhood diagram" });
	const root = diagram.getByRole("button", {
		name: "Inspect Root object (#223)",
		exact: true,
	});
	await root.focus();
	await page.keyboard.press("ArrowDown");
	await expect(
		diagram.getByRole("button", {
			name: "Inspect Graph node 0 (#1000)",
			exact: true,
		}),
	).toBeFocused();
	await page.keyboard.press("End");
	const last = diagram.getByRole("button", {
		name: "Inspect Graph node 99 (#1099)",
		exact: true,
	});
	await expect(last).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(
		page.getByRole("link", { name: "Open object", exact: true }),
	).toBeFocused();
	await page.keyboard.press("Shift+Tab");
	await expect(last).toBeFocused();
	await page.keyboard.press("Home");
	await expect(root).toBeFocused();
	await page.keyboard.press("ArrowUp");
	await expect(root).toBeFocused();

	await page.getByRole("button", { name: "Fit width" }).click();
	await expect(page.getByLabel("Graph zoom")).not.toHaveText("100%");
	await page.getByText("Nodes (401)", { exact: true }).click();
	const table = page.getByRole("table", { name: "Neighborhood nodes" });
	await expect(table.getByRole("row")).toHaveCount(51);
	await page.getByRole("button", { name: "Next page", exact: true }).click();
	await expect(table.getByRole("row")).toHaveCount(51);
	await page
		.getByRole("searchbox", { name: "Search loaded nodes" })
		.fill("Graph node 399");
	await expect(table.getByRole("row")).toHaveCount(2);
	await page
		.getByRole("button", { name: "Focus Graph node 399 in diagram" })
		.click();
	await expect(
		page.getByRole("button", { name: "Inspect Graph node 399 (#1399)" }),
	).toBeFocused();
	await expect(page.getByLabel("Graph zoom")).toHaveText("100%");
	await expect(
		page.getByRole("region", { name: "Selected node" }),
	).toContainText("Graph node 399");
	await page
		.getByRole("checkbox", { name: "Include objects of the same class" })
		.check();
	await page.getByRole("button", { name: "Load graph", exact: true }).click();
	await expect(
		page.getByText("402 nodes, including the root", { exact: false }),
	).toBeVisible();
	expect(requests.at(-1)?.searchParams.has("class_id__not_equals")).toBe(false);
	await expect(
		page.getByRole("button", { name: /Inspect Same class peer/ }),
	).toBeAttached();
	const relations = page.getByText("Direct relations (401)", { exact: true });
	await relations.click();
	await expect(
		page
			.getByRole("table", { name: "Direct neighborhood relations" })
			.getByRole("row"),
	).toHaveCount(51);
	await page.setViewportSize({ width: 390, height: 844 });
	await relations.focus();
	await page.keyboard.press("Tab");
	await expect(
		page.getByRole("region", { name: "Direct neighborhood relations" }),
	).toBeFocused();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	expect(
		(
			await new AxeBuilder({ page })
				.include("main")
				.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
				.analyze()
		).violations,
	).toEqual([]);
});

test("live class and object neighborhoods include their direct relations", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const headers = { Origin: new URL(page.url()).origin };
	const cleanup: string[] = [];
	const create = async (path: string, data: unknown) => {
		const url = /^\/classes\/\d+\/$/.test(path)
			? `/_hubuum-bff${path}objects`
			: `${api}${path}`;
		const response = await page.request.post(url, {
			headers,
			data,
		});
		expect(response.status(), `Create ${path}`).toBe(201);
		const result: { id: number } = await response.json();
		cleanup.push(`${path.replace(/\/$/, "")}/${result.id}`);
		return result.id;
	};
	try {
		const groups = await page.request.get(
			`${api}/iam/groups?limit=1&include_total=false`,
		);
		expect(groups.status()).toBe(200);
		const groupId = ((await groups.json()) as { id: number }[])[0].id;
		const suffix = Date.now();
		const collectionId = await create("/collections", {
			name: `Graph ${suffix}`,
			description: "Graph regression",
			group_id: groupId,
		});
		const classA = await create("/classes", {
			name: `Graph A ${suffix}`,
			description: "Root class",
			collection_id: collectionId,
			validate_schema: false,
		});
		const classB = await create("/classes", {
			name: `Graph B ${suffix}`,
			description: "Related class",
			collection_id: collectionId,
			validate_schema: false,
		});
		await create(`/classes/${classA}/relations`, {
			to_hubuum_class_id: classB,
		});
		const objectA = await create(`/classes/${classA}/`, {
			name: `Object A ${suffix}`,
			description: "Root object",
			collection_id: collectionId,
			hubuum_class_id: classA,
			data: {},
		});
		const objectB = await create(`/classes/${classB}/`, {
			name: `Object B ${suffix}`,
			description: "Related object",
			collection_id: collectionId,
			hubuum_class_id: classB,
			data: {},
		});
		const relationPath = `/classes/${classA}/${objectA}/relations/${classB}/${objectB}`;
		const sameClassPeer = await create(`/classes/${classA}/`, {
			name: `Same class peer ${suffix}`,
			description: "Peer",
			collection_id: collectionId,
			hubuum_class_id: classA,
			data: {},
		});
		const peerRelation = `/classes/${classA}/${sameClassPeer}/relations/${classB}/${objectB}`;
		expect(
			(await page.request.post(`${api}${peerRelation}`, { headers })).status(),
		).toBe(201);
		cleanup.push(peerRelation);
		expect(
			(await page.request.post(`${api}${relationPath}`, { headers })).status(),
		).toBe(201);
		cleanup.push(relationPath);
		for (const path of [
			`/classes/${classA}/graph`,
			`/objects/${classA}/${objectA}/graph`,
		]) {
			await page.goto(path);
			await expect(
				page.getByText("2 nodes, including the root · 1 direct relations", {
					exact: false,
				}),
			).toBeVisible();
			if (path.startsWith("/objects/")) {
				await expect(
					page.getByRole("button", { name: /Inspect Same class peer/ }),
				).toHaveCount(0);
				await page
					.getByRole("checkbox", { name: "Include objects of the same class" })
					.check();
				await page
					.getByRole("button", { name: "Load graph", exact: true })
					.click();
				await expect(
					page.getByRole("button", { name: /Inspect Same class peer/ }),
				).toBeVisible();
			}
			await page.getByRole("button", { name: /^Inspect .* B / }).click();
			await expect(
				page.getByRole("region", { name: "Selected node" }),
			).toContainText(/Related (class|object)/);
			await page.getByRole("link", { name: /^Open (class|object)$/ }).click();
			await page
				.getByRole("link", { name: "Neighborhood graph", exact: true })
				.click();
			await expect(
				page.getByRole("heading", { name: /neighborhood graph$/ }),
			).toBeVisible();
		}
	} finally {
		for (const path of cleanup.reverse()) {
			const response = await page.request.delete(`${api}${path}`, { headers });
			expect([204, 404], `Cleanup ${path}`).toContain(response.status());
		}
	}
});

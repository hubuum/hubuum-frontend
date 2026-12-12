import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
const api = "/_hubuum-bff/hubuum/api/v1";
const timestamp = "2025-01-01T00:00:00Z";
const base = {
	revision: 1,
	description: "Managed devices",
	created_at: timestamp,
	updated_at: timestamp,
};
const collection = { ...base, id: 7, name: "Operations" };
const group = {
	...base,
	id: 1,
	name: "Servers",
	collection,
	collection_id: 7,
	validate_schema: false,
};
const objects = ["web-01", "web-02", "db-03"].map((name, index) => ({
	...base,
	id: index + 1,
	hubuum_class_id: 1,
	collection_id: 7,
	name,
	data: {
		Environment: index === 2 ? "Development" : "Production",
		Memory: index === 2 ? 16 : 32,
		OS: "Fedora",
		...(index === 2 ? {} : { Owner: "Platform" }),
	},
	computed: { shared: { values: {}, errors: {} } },
}));

test.use({
	trace: "off",
	screenshot: "off",
	video: "off",
	viewport: { width: 1440, height: 900 },
});
test.beforeEach(async ({ page }) => {
	test.skip(
		!process.env.E2E_PASSWORD,
		"Requires a disposable authenticated backend.",
	);
	await page.goto("/login");
	const response = await page.request.post("/_hubuum-bff/auth/login", {
		headers: { Origin: new URL(page.url()).origin },
		data: {
			username: process.env.E2E_USERNAME ?? "admin",
			password: process.env.E2E_PASSWORD,
			identity_scope: "local",
		},
	});
	expect(response.status()).toBe(200);
	await page.route(`**${api}/classes?*`, (route) =>
		route.fulfill({ json: [group] }),
	);
	await page.route(`**${api}/classes/1`, (route) =>
		route.fulfill({ json: group }),
	);
	await page.route(`**${api}/collections?*`, (route) =>
		route.fulfill({ json: [collection] }),
	);
	await page.route(`**${api}/collections/7`, (route) =>
		route.fulfill({ json: collection }),
	);
	await page.route(`**${api}/classes/1/computed-fields*`, (route) =>
		route.fulfill({ json: { fields: [] } }),
	);
	await page.route(`**${api}/iam/me/computed-fields*`, (route) =>
		route.fulfill({ json: [] }),
	);
	await page.route("**/_hubuum-bff/classes/1/objects?*", (route) =>
		route.fulfill({ json: objects }),
	);
	for (const item of objects) {
		await page.route(`**${api}/classes/1/${item.id}`, (route) =>
			route.fulfill({ json: item }),
		);
		await page.route(
			`**${api}/classes/1/objects/${item.id}/related/graph?*`,
			(route) =>
				route.fulfill({
					json: {
						objects: objects.map((other) => ({
							...other,
							path: other.id === item.id ? [item.id] : [item.id, other.id],
						})),
						relations: objects
							.filter((other) => other.id !== item.id)
							.map((other) => ({
								id: other.id,
								from_hubuum_object_id: item.id,
								to_hubuum_object_id: other.id,
							})),
						class_relations: [],
					},
				}),
		);
	}
	// Make the layout independent of prior account settings.
	const params = new URLSearchParams({
		classId: "1",
		columns: JSON.stringify(
			["Environment", "Memory", "OS"].map((key) => JSON.stringify([key])),
		),
		raw: "1",
	});
	await page.goto(`/objects?${params}`);
	await expect(
		page.getByRole("button", { name: "Preview web-01" }),
	).toBeVisible();
});

test("inventory keeps the first row near the top and Dense fits more rows", async ({
	page,
}) => {
	const table = page.getByRole("table", { name: "Objects", exact: true });
	const row = table.getByRole("row").nth(1);
	await expect(row).toBeVisible();
	await expect(
		page.getByRole("columnheader", { name: /Memory/ }),
	).toBeVisible();
	for (const width of [1440, 1024, 390]) {
		await page.setViewportSize({ width, height: 860 });
		await expect
			.poll(async () => (await row.boundingBox())?.y)
			.toBeLessThan(255);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		).toBe(true);
	}
	await page.setViewportSize({ width: 1440, height: 860 });
	const heights: number[] = [];
	for (const density of ["comfortable", "compact", "dense"]) {
		await page
			.locator("html")
			.evaluate(
				(element, mode) => element.setAttribute("data-density", mode),
				density,
			);
		heights.push(
			await row.evaluate((element) => element.getBoundingClientRect().height),
		);
	}
	expect(heights[1]).toBeLessThan(heights[0]);
	expect(heights[2]).toBeLessThan(heights[1]);
});

test("the class picker, count and add button fit alongside the tools when space permits", async ({
	page,
}) => {
	const picker = page.getByRole("button", {
		name: "Objects class context: Servers",
	});
	const add = page.getByRole("button", { name: "New Server", exact: true });
	const filters = page.getByRole("button", {
		name: "Server filters",
		exact: true,
	});
	await expect(
		page.getByRole("button", { name: "Tools", exact: true }),
	).toHaveCount(0);
	await expect(
		page.getByRole("combobox", { name: /search scope/i }),
	).toHaveCount(0);
	for (const width of [1200, 1024, 768, 390, 320]) {
		await page.setViewportSize({ width, height: 600 });
		await expect(picker).toBeInViewport();
		await expect(add).toBeInViewport();
		await expect(filters).toBeInViewport();
		await expect(page.locator(".fab--create")).toHaveCount(0);
		expect((await add.locator("svg").boundingBox())?.width).toBeGreaterThan(12);
		if (width === 1200) {
			const title = await picker.boundingBox();
			const button = await filters.boundingBox();
			if (!title || !button) throw new Error("Missing header controls");
			expect(Math.abs(title.y - button.y)).toBeLessThan(6);
		}
		for (const [name, dialog] of [
			[/^Server filters/, "Server filters"],
			[/^Columns/, "Object columns"],
			[/^Aggregate/, "Group objects"],
		] as const) {
			await page.getByRole("button", { name }).click();
			const panel = page.getByRole("dialog", { name: dialog });
			await expect(panel).toBeInViewport({ ratio: 1 });
			await page.keyboard.press("Escape");
			await expect(panel).toBeHidden();
		}
	}
	await add.click();
	await expect(
		page.getByRole("dialog", { name: "Create Server" }),
	).toBeVisible();
});

test("Find keeps the current page and previous cursor when narrowing local results", async ({
	page,
}) => {
	await page.route("**/_hubuum-bff/classes/1/objects?*", (route) => {
		const second =
			new URL(route.request().url()).searchParams.get("cursor") === "second";
		return route.fulfill({
			json: second ? objects.slice(1) : [objects[0]],
			headers: second
				? { "X-Total-Count": "3" }
				: { "X-Total-Count": "3", "X-Next-Cursor": "second" },
		});
	});
	await page.reload();
	await page.getByRole("button", { name: "Next page" }).click();
	await expect(
		page.getByRole("button", { name: "Preview db-03" }),
	).toBeVisible();
	const count = page.locator(
		".object-count-create .resource-index-summary-item",
	);
	await expect(count).toHaveText("2/3");
	const find = page.getByRole("textbox", { name: /Find objects/ });
	await find.fill("Development");
	await find.press("Enter");
	await expect(page).toHaveURL(
		(url) =>
			url.searchParams.get("search") === "Development" &&
			url.searchParams.get("cursor") === "second",
	);
	await expect(
		page.getByRole("button", { name: "Preview web-02" }),
	).toBeHidden();
	await expect(count).toHaveText("1/3");
	await expect(
		page.getByRole("button", { name: "Previous page" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Clear object filter" }).click();
	await expect(count).toHaveText("2/3");
	await expect(
		page.getByRole("button", { name: "Preview web-02" }),
	).toBeVisible();
	await page.getByRole("button", { name: "Previous page" }).click();
	await expect(
		page.getByRole("button", { name: "Preview web-01" }),
	).toBeVisible();
});

test("reopening a duplicate field filter keeps a single removable condition", async ({
	page,
}) => {
	const url = new URL(page.url());
	const filter = {
		field: "json_data",
		operator: "equals",
		value: "Production",
		path: ["Environment"],
	};
	url.searchParams.set("objectFilters", JSON.stringify([filter, filter]));
	await page.goto(url.href);
	await expect(page).toHaveURL(
		(current) =>
			current.searchParams.get("objectFilters") === JSON.stringify([filter]),
	);
	await page
		.getByRole("button", { name: "Production", exact: true })
		.first()
		.click();
	await expect(
		page.getByRole("button", { name: "Already filtered" }),
	).toBeDisabled();
	await page.keyboard.press("Escape");
	await page.getByRole("button", { name: "Server filters 1" }).click();
	await expect(
		page.getByRole("button", { name: "Remove Environment filter" }),
	).toHaveCount(1);
	await page.keyboard.press("Escape");
	await page
		.getByRole("group", { name: "Active server filters" })
		.getByRole("button", { name: /Remove Environment/ })
		.click();
	await expect(page).toHaveURL(
		(current) => !current.searchParams.has("objectFilters"),
	);
});

test("Space previews, follows connections, branches, and restores the table position", async ({
	page,
}) => {
	const table = page.getByRole("table", { name: "Objects", exact: true });
	await expect(table).toHaveAttribute("tabindex", "0");
	await table.focus();
	await expect(table).toBeFocused();
	await page.keyboard.press("ArrowDown");
	const row = table.getByRole("row").nth(1);
	await expect(row).toBeFocused();
	const y = await row.evaluate(
		(element) => element.getBoundingClientRect().top,
	);
	await page.keyboard.press("Space");
	const dialog = page.getByRole("dialog", { name: "Resource preview" });
	await expect(dialog.getByRole("heading", { name: "web-01" })).toBeVisible();
	await page.keyboard.press("ArrowDown");
	await expect(dialog.getByRole("heading", { name: "web-02" })).toBeVisible();
	await dialog.getByRole("button", { name: /db-03 object/ }).click();
	await expect(dialog.getByRole("heading", { name: "db-03" })).toBeVisible();
	await dialog.getByRole("button", { name: /Back/ }).click();
	await dialog.getByRole("button", { name: /Operations collection/ }).click();
	await expect(
		dialog.getByRole("heading", { name: "Operations" }),
	).toBeVisible();
	await expect(dialog.getByRole("navigation")).not.toContainText("db-03");
	await page.keyboard.press("Escape");
	await expect(row).toBeFocused();
	expect(
		await row.evaluate((element) => element.getBoundingClientRect().top),
	).toBe(y);
});

test("comparison uses typed values, selected rows and the chosen reference", async ({
	page,
}) => {
	const errors: string[] = [];
	page.on("console", (message) => {
		if (message.text().includes("Maximum update depth"))
			errors.push(message.text());
	});
	await page.getByRole("checkbox", { name: "Select object web-01" }).check();
	await page.getByRole("checkbox", { name: "Select object db-03" }).check();
	await page.getByRole("button", { name: "Compare", exact: true }).click();
	const dialog = page.getByRole("dialog", { name: "Compare 2 objects" });
	await expect(dialog.getByRole("table")).toContainText("Missing");
	await expect(dialog.getByRole("rowheader", { name: "OS" })).toHaveCount(0);
	await dialog.getByLabel("Differences only").uncheck();
	await expect(dialog.getByRole("rowheader", { name: "OS" })).toBeVisible();
	await dialog.getByLabel("Reference").selectOption("3");
	await expect(dialog.getByRole("columnheader").nth(1)).toContainText("db-03");
	await dialog.getByLabel("Compare connections").check();
	await expect(dialog.getByRole("table")).toContainText("Connected");
	await dialog.getByRole("button", { name: "Download" }).click();
	const file = page.waitForEvent("download");
	await dialog.getByRole("menuitem", { name: /CSV/ }).click();
	expect((await file).suggestedFilename()).toContain("object-comparison");
	expect(errors).toEqual([]);
});

test("column funnels fit beside sorting and open the visible distribution independently", async ({
	page,
}) => {
	const header = page.getByRole("columnheader", { name: /Environment/ });
	const sort = header.getByRole("button", {
		name: "Sort loaded rows by Environment",
	});
	const funnel = header.getByRole("button", {
		name: /Filter Environment by value/,
	});
	const dialog = page.getByRole("dialog", { name: "Environment" });
	await expect(funnel).toBeVisible();
	const [heading, arrow, button] = await Promise.all([
		header.boundingBox(),
		sort.boundingBox(),
		funnel.boundingBox(),
	]);
	if (!heading || !arrow || !button) throw new Error("Missing column controls");
	expect(heading.height).toBeLessThan(40);
	expect(button.width).toBe(24);
	expect(button.x).toBeGreaterThanOrEqual(arrow.x + arrow.width);
	expect(button.x - arrow.x - arrow.width).toBeLessThan(5);
	await sort.click();
	await expect(header).toHaveAttribute("aria-sort", "ascending");
	await expect(dialog).toBeHidden();
	await sort.press("Tab");
	await expect(funnel).toBeFocused();
	await funnel.press("Enter");
	await expect(dialog).toContainText("3 visible rows");
	await page.keyboard.press("Escape");
	await expect(funnel).toBeFocused();
	await funnel.click();
	await dialog
		.getByRole("button", { name: '"Production" 2', exact: true })
		.click();
	await expect(funnel).toHaveAccessibleName(
		"Filter Environment by value (filter active)",
	);
	await expect(header).toHaveAttribute("aria-sort", "ascending");
	await page.getByRole("button", { name: /Remove Environment equals/ }).click();
	await expect(funnel).toHaveAccessibleName("Filter Environment by value");
});

test("field actions filter server data, display page counts, and save a view", async ({
	page,
}) => {
	await page.route(`**${api}/classes/1/1/history?*`, (route) =>
		route.fulfill({
			json: [
				{
					...objects[0],
					data: { Environment: "Staging" },
					history_id: 10,
					valid_from: timestamp,
				},
			],
		}),
	);
	await page
		.getByRole("button", { name: "Production", exact: true })
		.first()
		.click();
	const dialog = page.getByRole("dialog", { name: "Environment" });
	await dialog.getByRole("button", { name: "View change history" }).click();
	await expect(dialog).toContainText("Staging");
	await dialog.getByRole("button", { name: "Show distribution" }).click();
	await expect(dialog).toContainText("3 visible rows");
	await dialog.getByRole("button", { name: "Exclude value" }).click();
	await expect(page).toHaveURL(
		(url) => !!url.searchParams.get("objectFilters")?.includes("not_equals"),
	);
	await expect(
		page.getByRole("columnheader", { name: /Memory/ }),
	).toBeVisible();
	await page.getByRole("button", { name: "View ▾" }).click();
	await page.getByRole("button", { name: "Save view" }).click();
	const name = `Non-production ${Date.now()}`;
	await page
		.getByRole("dialog", { name: "Save view" })
		.getByLabel("Name")
		.fill(name);
	await page.getByRole("button", { name: "Save", exact: true }).click();
	await page.getByRole("link", { name: /^Home/ }).first().click();
	await page.getByRole("link", { name }).click();
	await expect(page).toHaveURL(
		(url) =>
			!!url.searchParams.get("columns")?.includes("Memory") &&
			!!url.searchParams.get("objectFilters")?.includes("not_equals"),
	);
});

for (const [action, operator] of [
	["Exclude value", "not_regex"],
	["Filter to value", "regex"],
] as const) {
	test(`${action} matches the exact OS version on the server`, async ({
		page,
	}) => {
		const path = ["facts", "operating_system", "version"];
		const versions = ["8.10", "8.1", "8X10"];
		const rows = objects.map((item, index) => ({
			...item,
			data: { facts: { operating_system: { version: versions[index] } } },
		}));
		await page.route("**/_hubuum-bff/classes/1/objects?*", (route) => {
			const params = new URL(route.request().url()).searchParams;
			const predicate = params.get(`json_data__${operator}`);
			if (predicate !== "facts,operating_system,version=^8\\.10$") {
				return route.fulfill({ json: rows });
			}
			return route.fulfill({
				json: rows.filter(
					(_, i) => (versions[i] === "8.10") === (operator === "regex"),
				),
			});
		});
		const params = new URLSearchParams({
			classId: "1",
			columns: JSON.stringify([JSON.stringify(path)]),
			raw: "1",
		});
		await page.goto(`/objects?${params}`);
		await page.getByRole("button", { name: "8.10", exact: true }).click();
		await page
			.getByRole("dialog")
			.getByRole("button", { name: action })
			.click();
		await expect(page.getByRole("button", { name: /^8[.X]10?$/ })).toHaveText(
			operator === "regex" ? ["8.10"] : ["8.1", "8X10"],
		);
	});
}

test("adding a column from a preview keeps existing columns and returns control to the table", async ({
	page,
}) => {
	await page.getByRole("button", { name: "Preview web-01" }).click();
	const preview = page.getByRole("dialog", { name: "Resource preview" });
	await preview.getByRole("button", { name: "Platform", exact: true }).click();
	await page
		.getByRole("dialog", { name: "Owner" })
		.getByRole("button", { name: "Show distribution", exact: true })
		.click();
	await expect(page.getByRole("dialog", { name: "Owner" })).toContainText(
		"3 visible rows",
	);
	await page.getByRole("button", { name: "Add as table column" }).click();
	await expect(preview).toBeHidden();
	await expect(page.getByRole("columnheader", { name: /Owner/ })).toBeVisible();
	await expect(
		page.getByRole("columnheader", { name: /Memory/ }),
	).toBeVisible();
	await page.getByRole("button", { name: "View ▾" }).click();
	await expect(page.getByRole("button", { name: "Save view" })).toBeVisible();
});

test("read-only time travel keeps the instant while following a class", async ({
	page,
}) => {
	const requests: string[] = [];
	for (const [path, item] of [
		["1/1", objects[0]],
		["1", group],
	] as const) {
		await page.route(`**${api}/classes/${path}/history/as-of?*`, (route) => {
			requests.push(
				new URL(route.request().url()).searchParams.get("at") ?? "",
			);
			return route.fulfill({
				json: {
					...item,
					history_id: 1,
					op: "update",
					valid_from: timestamp,
					name: `Past ${item.name}`,
				},
			});
		});
	}
	await page.getByRole("button", { name: "Preview web-01" }).click();
	const dialog = page.getByRole("dialog", { name: "Resource preview" });
	await dialog.getByText("Browse at a point in time").click();
	await dialog.getByLabel("Local time").fill("2026-01-12T09:00");
	await dialog.getByRole("button", { name: "View snapshot" }).click();
	await expect(
		dialog.getByRole("heading", { name: "Past web-01" }),
	).toBeVisible();
	await expect(dialog.getByRole("link", { name: "Open" })).toHaveCount(0);
	await dialog.getByRole("button", { name: /Past Servers class/ }).click();
	await expect(
		dialog.getByRole("heading", { name: "Past Servers" }),
	).toBeVisible();
	expect(requests.length).toBeGreaterThanOrEqual(2);
	expect(new Set(requests).size).toBe(1);
	await dialog.getByRole("button", { name: "Return to live" }).click();
	await expect(dialog.getByRole("heading", { name: "Servers" })).toBeVisible();
});

test("a saved trail reopens its branch with the viewer’s data", async ({
	page,
}) => {
	await page.getByRole("button", { name: "Preview web-01" }).click();
	const dialog = page.getByRole("dialog", { name: "Resource preview" });
	await dialog.getByRole("button", { name: /db-03 object/ }).click();
	await dialog.getByRole("button", { name: "Save trail" }).click();
	const modal = page.getByRole("dialog", { name: "Save trail" });
	await modal.getByLabel("Name").fill("Check dependencies");
	await modal.getByRole("button", { name: "Save", exact: true }).click();
	await dialog.getByRole("button", { name: "Close preview" }).click();
	await page.getByRole("link", { name: /^Home/ }).first().click();
	await page.route(`**${api}/classes/1/3`, (route) =>
		route.fulfill({ json: { ...objects[2], name: "renamed-db" } }),
	);
	await page.getByRole("link", { name: "Check dependencies" }).click();
	await expect(
		dialog.getByRole("heading", { name: "renamed-db" }),
	).toBeVisible();
	await dialog.getByRole("button", { name: /Back/ }).click();
	await expect(dialog.getByRole("heading", { name: "web-01" })).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(page).toHaveURL(/\/app$/);
});

test("Pathfinder highlights direct routes between loaded nodes", async ({
	page,
}) => {
	await page.goto("/objects/1/1/graph");
	await page.getByText("Pathfinder", { exact: true }).click();
	await page.getByLabel("From node").selectOption("2");
	await page.getByLabel("To node").selectOption("3");
	await expect(page.getByText("2 hops", { exact: true })).toBeVisible();
	await expect(page.getByRole("button", { name: "Save trail" })).toBeVisible();
});

test("mobile classes offer cards and a draggable, accessible preview", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/classes");
	await expect(
		page.getByText("Managed devices", { exact: true }),
	).toBeVisible();
	await page.getByRole("button", { name: "Preview Servers" }).click();
	const dialog = page.getByRole("dialog", { name: "Resource preview" });
	await expect(dialog.getByRole("heading", { name: "Servers" })).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	expect(
		(
			await new AxeBuilder({ page })
				.include('[role="dialog"]')
				.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
				.analyze()
		).violations,
	).toEqual([]);
	const bounds = await dialog
		.getByRole("button", { name: "Resize preview" })
		.boundingBox();
	if (!bounds) throw new Error("Missing drag handle");
	await page.mouse.move(bounds.x + 10, bounds.y + 10);
	await page.mouse.down();
	await page.mouse.move(bounds.x + 10, bounds.y + 160);
	await page.mouse.up();
	await expect(dialog).toBeHidden();
	await page.getByRole("button", { name: "Full table" }).click();
	await expect(page.getByRole("button", { name: "Cards" })).toBeVisible();
});

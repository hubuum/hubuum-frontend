import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, test } from "@playwright/test";
import { isolatePreferences } from "./isolated-preferences";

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
	await isolatePreferences(page);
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

test("class overview keeps discovery compact and jumps directly to computed fields", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	const description =
		"Servers used by the operations team for incident response and scheduled maintenance. ".repeat(
			3,
		);
	await page.route(`**${api}/classes/1?include=collection`, (route) =>
		route.fulfill({ json: { ...group, description } }),
	);
	await page.route(`**${api}/classes/1/related/relations?*`, (route) =>
		route.fulfill({
			json: [2, 3].map((id) => ({
				id,
				from_hubuum_class_id: 1,
				to_hubuum_class_id: id,
			})),
		}),
	);
	await page.route(`**${api}/classes/1/schema/revisions?*`, (route) =>
		route.fulfill({ status: 404, json: {} }),
	);
	await page.route(`**${api}/classes/1/fields?*`, (route) =>
		route.fulfill({
			json: {
				sampled_objects: 100,
				effective_sample_limit: 100,
				max_depth: 6,
				truncation: [],
				fields: Array.from({ length: 115 }, (_, i) => ({
					field: `data.value${i}`,
					path: [{ name: `value${i}` }],
					source: "data",
					types: { string: 100 },
					object_count: 100,
					observation_count: 100,
					example: "Sample",
				})),
			},
		}),
	);
	await page.route(`**${api}/classes/1/computed-fields`, (route) =>
		route.fulfill({
			json: {
				definitions: [
					{
						id: 1,
						class_id: 1,
						key: "dual_stack",
						label: "Dual stack",
						description: "The first interface supports IPv4 and IPv6.",
						enabled: true,
						revision: 2,
						result_type: "boolean",
						operation: { type: "all_present", paths: [["ipv4"], ["ipv6"]] },
					},
				],
				state: { evaluation_revision: 4, rebuild_status: "ready" },
			},
		}),
	);
	await page.goto("/classes/1");
	const panel = page.getByRole("region", {
		name: "Discover fields",
		exact: true,
	});
	await expect(panel).toContainText("115 matching fields");
	const relations = page.getByRole("region", { name: "Class relations" });
	await expect(relations).toContainText("2 direct");
	expect(await relations.evaluate((el) => el.clientHeight)).toBeLessThan(320);
	const fieldWidth = async (field: string) =>
		page
			.getByRole("button", { name: new RegExp(`^Edit class ${field}\\.`) })
			.evaluate((el) => el.clientWidth);
	expect(await fieldWidth("description")).toBeGreaterThan(
		(await fieldWidth("name")) * 1.5,
	);
	const controlBounds = async () =>
		Promise.all(
			[
				panel.getByLabel("Sample limit"),
				panel.getByLabel("Discovery depth"),
				panel.getByRole("button", { name: "Refresh fields" }),
				panel.getByRole("link", { name: "Suggest a schema" }),
				panel.getByLabel("Search discovered fields"),
				panel.getByLabel("Field source"),
			].map((control) =>
				control.evaluate((el) => {
					const { top, bottom } = el.getBoundingClientRect();
					return [Math.round(top), Math.round(bottom)];
				}),
			),
		);
	const bounds = await controlBounds();
	for (const pair of bounds) expect(pair).toEqual(bounds[0]);
	const results = panel.getByRole("region", { name: "Discovered fields" });
	expect(
		await results.evaluate(
			(el) =>
				el.clientHeight < el.scrollHeight &&
				el.clientHeight <= window.innerHeight / 2,
		),
	).toBe(true);
	await page
		.getByRole("link", { name: "Computed fields", exact: true })
		.click();
	const computed = page.getByRole("heading", {
		name: "Computed fields",
		exact: true,
	});
	await expect(computed).toBeInViewport();
	await expect(page).toHaveURL(/#computed-fields$/);
	const scopes = page.locator("#computed-fields").getByRole("article");
	await expect(scopes).toHaveCount(2);
	await expect(scopes.first()).toContainText("Dual stack");
	await expect(
		scopes.last().getByRole("button", { name: "New field" }),
	).toBeInViewport();
	const [shared, personal] = await scopes.evaluateAll((items) =>
		items.map((item) => item.getBoundingClientRect().toJSON()),
	);
	expect(personal.top).toBeGreaterThanOrEqual(shared.bottom);
	expect(personal.height).toBeLessThan(shared.height);
	await page.reload();
	await expect(panel).toContainText("115 matching fields");
	await expect(computed).toBeInViewport();
	await page.setViewportSize({ width: 390, height: 844 });
	await page
		.getByRole("link", { name: "Discover fields", exact: true })
		.click();
	await expect(panel.getByRole("heading")).toBeInViewport();
	const [limit, depth, refresh, suggest, search, source] =
		await controlBounds();
	expect(limit).toEqual(depth);
	expect(refresh).toEqual(suggest);
	expect(search).toEqual(source);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
	await panel.getByLabel("Search discovered fields").fill("value114");
	await expect(panel).toContainText("1 matching fields");
	await page.getByRole("button", { name: "Edit class", exact: true }).click();
	await expect(
		page.getByLabel("Class description", { exact: true }),
	).toHaveValue(description);
});

test("audit toolbar groups related controls and keeps pagination available for later pages", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.route(`**${api}/classes/1?include=collection`, (route) =>
		route.fulfill({ json: group }),
	);
	await page.route(`**${api}/classes/1/events?*`, (route) => {
		const params = new URL(route.request().url()).searchParams;
		const included = params.has("include_relations");
		const id = params.has("cursor") ? 2 : 1;
		return route.fulfill({
			headers: included && id === 1 ? { "x-next-cursor": "second" } : {},
			json: included
				? [
						{
							id,
							event_id: `event-${id}`,
							occurred_at: timestamp,
							entity_id: 1,
							entity_type: "class",
							entity_name: group.name,
							action: "update",
							summary: "Changed class",
						},
					]
				: [],
		});
	});
	await page.route(`**${api}/classes/1/history?*`, (route) =>
		route.fulfill({
			json: [{ ...group, history_id: 1, valid_from: timestamp, op: "INSERT" }],
		}),
	);
	await page.route(`**${api}/search`, (route) =>
		route.fulfill({ json: { kind: "audit_event", results: [], total: 0 } }),
	);
	await page.goto("/classes/1");
	await page
		.getByRole("link", { name: "Audit and history", exact: true })
		.click();
	const audit = page.getByRole("region", { name: "Recent audit events" });
	const match = audit.getByRole("group", { name: "Match history by" });
	const include = audit.getByRole("checkbox", {
		name: "Include direct relation activity",
	});
	const next = audit.getByRole("button", { name: "Next page" });
	await expect(audit).toContainText("No audit events are visible.");
	await expect(next).toHaveCount(0);
	await expect(audit.getByRole("button", { name: "Download" })).toHaveCount(0);
	await include.click();
	await expect(include).toBeChecked();
	await expect(next).toBeEnabled();
	for (const density of ["comfortable", "compact", "dense"]) {
		await page
			.locator("html")
			.evaluate((el, mode) => el.setAttribute("data-density", mode), density);
		const [heading, selector, checkbox, pager] = await Promise.all(
			[audit.getByRole("heading"), match, include, next].map((locator) =>
				locator.evaluate((el) => {
					const { left, right, top, height } = el.getBoundingClientRect();
					return { left, right, center: top + height / 2, height };
				}),
			),
		);
		expect(selector.left - heading.right).toBeGreaterThan(8);
		expect(checkbox.left - selector.right).toBeGreaterThan(8);
		expect(Math.abs(checkbox.center - selector.center)).toBeLessThan(2);
		expect(pager.height).toBeCloseTo(selector.height, 0);
	}
	await next.click();
	await expect(audit.getByRole("row", { name: /event-2/ })).toBeVisible();
	await audit.getByRole("button", { name: "First page" }).click();
	await expect(next).toBeEnabled();
	await audit.getByRole("button", { name: "Recorded name" }).click();
	await expect(include).toBeDisabled();
	await expect(audit).toContainText("No audit events are visible.");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(match).toBeVisible();
	await expect(page.getByLabel("Snapshot as of")).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
	await audit.getByRole("button", { name: "Entity ID" }).click();
	await expect(next).toBeEnabled();
	expect(await audit.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
		true,
	);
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

test("an empty page Find offers a class query only when there are other pages", async ({
	page,
}) => {
	const find = page.getByRole("textbox", { name: /Find objects/ });
	const expand = page.getByRole("button", {
		name: "Clear Find and open server filters",
	});
	await find.fill("web-99");
	await find.press("Enter");
	await expect(page.getByText(/No loaded objects match/)).toBeVisible();
	await expect(expand).toHaveCount(0);
	await page.route("**/_hubuum-bff/classes/1/objects?*", (route) =>
		route.fulfill({ json: objects, headers: { "X-Next-Cursor": "next" } }),
	);
	await page.reload();
	await expand.click();
	await expect(find).toHaveValue("");
	const menu = page.getByRole("dialog", { name: "Server filters" });
	await expect(menu.getByLabel("Server filter field")).toBeFocused();
	await expect(menu.getByLabel("Server filter value")).toHaveValue("web-99");
	await page.keyboard.press("Escape");
	await expect(
		page.getByRole("button", { name: "Server filters" }),
	).toBeFocused();
});

test("compact inventory headings preserve unknown totals and a single create action", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.route(`**${api}/classes?*`, (route) =>
		route.fulfill({ json: [group], headers: { "X-Total-Count": "7" } }),
	);
	for (const [path, name, button, count] of [
		["/classes", "Servers", "New class", "1/7"],
		["/collections", "Operations", "New collection", "1 loaded"],
	]) {
		await page.goto(path);
		const preview = page.getByRole("button", { name: `Preview ${name}` });
		await expect(preview).toBeVisible();
		const link = page
			.getByRole("main")
			.getByRole("link", { name, exact: true });
		await expect(
			page.getByRole("button", { name: button, exact: true }),
		).toBeVisible();
		await expect(
			page.locator(".object-count-create .resource-index-summary-item"),
		).toHaveText(count);
		const eye = await preview.boundingBox();
		const label = await link.boundingBox();
		expect(eye && label && eye.x + eye.width <= label.x).toBeTruthy();
	}
});

test("Server filters align the controls and fit the full Match label", async ({
	page,
}) => {
	await page.getByRole("button", { name: "Server filters" }).click();
	const filters = page.getByRole("dialog", { name: "Server filters" });
	const field = filters.getByLabel("Server filter field");
	const match = filters.getByLabel("Server filter operator");
	const value = filters.getByLabel("Server filter value");
	const exclude = filters.getByRole("checkbox", { name: "Exclude matches" });
	const excludeBox = exclude.locator("..");
	const add = filters.getByRole("button", { name: "Add filter" });
	await page.evaluate(() => document.fonts.ready);

	async function expectAligned(...controls: (typeof match)[]) {
		const boxes = await Promise.all(
			controls.map((control) =>
				control.evaluate((element) => {
					const { top, bottom } = element.getBoundingClientRect();
					return { top, bottom };
				}),
			),
		);
		for (const edge of ["top", "bottom"] as const) {
			const positions = boxes.map((box) => box[edge]);
			expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(0.5);
		}
	}

	// Native selects clip the displayed text without reporting scroll overflow.
	// Measure the same control at its intrinsic width, including its arrow.
	async function expectOptionsToFit(selectedOnly = false) {
		const spareWidth = await match.evaluate(
			(select: HTMLSelectElement, selectedOnly) => {
				const probe = select.cloneNode(true) as HTMLSelectElement;
				if (selectedOnly)
					probe.replaceChildren(select.selectedOptions[0].cloneNode(true));
				probe.style.cssText =
					"position:absolute; visibility:hidden; width:max-content";
				select.after(probe);
				const spare = select.clientWidth - probe.clientWidth;
				probe.remove();
				return spare;
			},
			selectedOnly,
		);
		expect(spareWidth).toBeGreaterThanOrEqual(-1);
		expect(
			await filters.evaluate((el) => el.scrollWidth - el.clientWidth),
		).toBeLessThanOrEqual(1);
	}
	for (const density of ["comfortable", "compact", "dense"]) {
		await page
			.locator("html")
			.evaluate((el, mode) => el.setAttribute("data-density", mode), density);
		await page.setViewportSize({ width: 1100, height: 780 });
		await field.selectOption("name");
		await expect(match).toHaveValue("icontains");
		await expectOptionsToFit();
		await expectAligned(field, match, value, excludeBox, add);
		await field.selectOption("created_at");
		await match.selectOption("between");
		await expectAligned(
			field,
			match,
			filters.getByLabel("Pick start date and time"),
			excludeBox,
			add,
		);
		await field.selectOption({ label: "Environment · string" });
		await filters.getByText("Text", { exact: true }).click();
		await value.fill("Production");
		await exclude.check();
		await expect(add).toBeEnabled();
		await expectAligned(match, value, excludeBox, add);
		await exclude.uncheck();
		await filters.getByText("IP / network", { exact: true }).click();
		await expect(match).toHaveValue("inet_equals");
		await expectOptionsToFit();
		await page.setViewportSize({ width: 768, height: 740 });
		await expectAligned(excludeBox, add);
		await page.setViewportSize({ width: 320, height: 740 });
		await expectOptionsToFit(true);
		await field.selectOption("name");
		await expect(match).toHaveValue("icontains");
		await expectOptionsToFit(true);
		await page.setViewportSize({ width: 768, height: 740 });
		await expectAligned(excludeBox, add);
	}
});

test("the count sets page size, keeps the view and resets both cursors", async ({
	page,
}) => {
	await page.route(`**${api}/config`, (route) =>
		route.fulfill({
			json: { pagination: { default_page_limit: 100, max_page_limit: 175 } },
		}),
	);
	const url = new URL(page.url());
	url.searchParams.set("limit", "75");
	url.searchParams.set("cursor", "later-page");
	url.searchParams.set("aggregateCursor", "later-group");
	url.searchParams.set("search", "web");
	url.searchParams.set("sort", "-name");
	await page.goto(url.href);
	const picker = page.getByRole("combobox", { name: "Rows per page" });
	await expect(picker).toHaveValue("75");
	await expect(picker.getByRole("option")).toHaveText([
		"25 rows",
		"50 rows",
		"75 rows",
		"100 rows",
		"MAX (175)",
	]);
	const request = page.waitForRequest((request) => {
		const target = new URL(request.url());
		return (
			target.pathname.endsWith("/classes/1/objects") &&
			target.searchParams.get("limit") === "175"
		);
	});
	await picker.selectOption({ label: "MAX (175)" });
	expect(new URL((await request).url()).searchParams.has("cursor")).toBe(false);
	const params = new URL(page.url()).searchParams;
	expect(params.has("cursor")).toBe(false);
	expect(params.has("aggregateCursor")).toBe(false);
	for (const key of ["search", "sort", "columns", "classId"]) {
		expect(params.get(key)).toBe(url.searchParams.get(key));
	}
	await expect(
		page.getByRole("button", { name: "Preview db-03" }),
	).toBeHidden();
	await picker.selectOption("50");
	await expect(page).toHaveURL((url) => url.searchParams.get("limit") === "50");
});

test("short fields fit their controls and retain a manual width", async ({
	page,
}) => {
	const url = new URL(page.url());
	url.searchParams.set("raw", "0");
	await page.setViewportSize({ width: 1100, height: 800 });
	await page.goto(url.href);
	const header = page.getByRole("columnheader", { name: /Memory/ });
	const environment = page.getByRole("columnheader", { name: /Environment/ });
	const width = () =>
		header.evaluate((cell) => cell.getBoundingClientRect().width);
	await expect(header).toBeVisible();
	const initial = await width();
	expect(initial).toBeLessThan(
		await environment.evaluate((cell) => cell.getBoundingClientRect().width),
	);
	const scroll = page.getByRole("region", { name: "Objects table" });
	expect(
		await scroll.evaluate((el) => el.scrollWidth - el.clientWidth),
	).toBeLessThanOrEqual(1);
	const handle = await header.locator(".resize-handle").boundingBox();
	if (!handle) throw new Error("Missing column resize handle");
	const x = handle.x + handle.width / 2;
	const y = handle.y + handle.height / 2;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x + 45, y);
	await page.mouse.up();
	await expect.poll(width).toBeGreaterThan(initial + 40);
	await page.reload();
	await expect.poll(width).toBeGreaterThan(initial + 40);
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

test("Peek filters properties in place and keeps actions and context links accessible", async ({
	page,
}) => {
	const current = {
		...objects[0],
		data: {
			facts: {
				hardware: {
					model: `Model-${"A".repeat(80)}`,
					cores: 12,
					os: "Linux",
				},
				location: { rack: "A1" },
			},
		},
	};
	const peers = objects.slice(1).map((item) => ({
		...item,
		data: {
			facts: {
				hardware: { model: "B", cores: 8, os: "Linux", serial: "peer-serial" },
				location: { rack: "A1" },
			},
		},
	}));
	await page.route(`**${api}/classes/1/1`, (route) =>
		route.fulfill({ json: current }),
	);
	await page.route("**/_hubuum-bff/classes/1/objects?*", (route) =>
		route.fulfill({ json: [current, ...peers] }),
	);
	await page.getByRole("button", { name: "Preview web-01" }).click();
	const preview = page.getByRole("dialog", { name: "Resource preview" });
	const header = preview.locator("header");
	await expect(header).toContainText("object #1 · Revision 1");
	await expect(
		header.getByRole("button", { name: /Servers class/ }),
	).toBeVisible();
	await expect(
		header.getByRole("button", { name: /Operations collection/ }),
	).toBeVisible();
	const properties = preview.getByRole("region", { name: "Object properties" });
	const toggle = preview.getByRole("switch", { name: "What’s unusual?" });
	const count = properties.locator(".preview-property-count");
	const common = properties.getByRole("button", { name: "Linux", exact: true });
	const location = properties.getByText("facts.location", { exact: true });
	const missing = properties.getByText("Missing", { exact: true });
	await expect(toggle).not.toBeChecked();
	await expect(count).toHaveText("4");
	await expect(common).toBeVisible();
	await expect(location).toBeVisible();
	await expect(missing).toBeHidden();
	await toggle.press("Enter");
	await expect(toggle).toBeChecked();
	await expect(
		properties.getByText("facts.hardware", { exact: true }),
	).toHaveCount(1);
	await expect(count).toHaveText("3");
	await expect(properties).toContainText("2 other objects");
	await expect(missing).toBeVisible();
	await expect(properties).not.toContainText("peer-serial");
	await expect(common).toBeHidden();
	await expect(location).toBeHidden();
	for (const [theme, width] of [
		["light", 1280],
		["dark", 390],
	] as const) {
		await page.setViewportSize({ width, height: 780 });
		await page
			.locator("html")
			.evaluate((el, theme) => el.setAttribute("data-theme", theme), theme);
		const panelColor = await preview.evaluate(async (el) => {
			await Promise.all(
				el
					.getAnimations({ subtree: true })
					.map((animation) => animation.finished.catch(() => undefined)),
			);
			return getComputedStyle(el).backgroundColor;
		});
		await expect(
			preview.getByRole("button", { name: "Close preview" }).locator(".."),
		).toHaveCSS("background-color", panelColor);
		expect(
			await preview.evaluate((el) => el.scrollWidth - el.clientWidth),
		).toBeLessThanOrEqual(1);
		expect(
			(
				await new AxeBuilder({ page })
					.include('[role="dialog"]')
					.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
					.analyze()
			).violations,
		).toEqual([]);
	}
	const cores = properties.getByRole("button", { name: "12", exact: true });
	await cores.click();
	const actions = page.getByRole("dialog", { name: "facts.hardware.cores" });
	await expect(
		actions.getByRole("button", { name: "Copy value" }),
	).toBeVisible();
	await page.keyboard.press("Escape");
	await expect(cores).toBeFocused();
	await toggle.press("Space");
	await expect(toggle).not.toBeChecked();
	await expect(count).toHaveText("4");
	await expect(cores).toBeVisible();
	await expect(common).toBeVisible();
	await expect(location).toBeVisible();
	await expect(missing).toBeHidden();
});

test("returning from field actions preserves an immediate focus change in Peek", async ({
	page,
}) => {
	await page.getByRole("button", { name: "Preview web-01" }).click();
	const preview = page.getByRole("dialog", { name: "Resource preview" });
	const toggle = preview.getByRole("switch", { name: "What’s unusual?" });
	await preview.getByRole("button", { name: "Fedora", exact: true }).click();
	await expect(page.getByRole("button", { name: "Copy value" })).toBeVisible();
	// Move focus as soon as Peek becomes interactive, before the next animation frame.
	await toggle.evaluate((el) => {
		const observer = new MutationObserver(() => {
			if (el.closest("[inert]")) return;
			observer.disconnect();
			el.focus();
		});
		observer.observe(document.body, {
			attributes: true,
			attributeFilter: ["inert"],
			subtree: true,
		});
	});
	await page.keyboard.press("Escape");
	await expect(page.getByRole("button", { name: "Copy value" })).toBeHidden();
	await page.evaluate(
		() =>
			new Promise<void>((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
			),
	);
	await expect(toggle).toBeFocused();
	await page.keyboard.press("Space");
	await expect(toggle).toBeChecked();
});

test("Peek keeps the name and switch pinned while filtering repeated identity values", async ({
	page,
}) => {
	const name = "web-01.example.org";
	const current = {
		...objects[0],
		name,
		description: `${name} (192.0.2.1)`,
		data: {
			identity: { hostname: "web-01", fqdn: name, address: "192.0.2.1" },
			metrics: Object.fromEntries(
				Array.from({ length: 60 }, (_, i) => [`metric_${i}`, i]),
			),
		},
	};
	await page.route(`**${api}/classes/1/1`, (route) =>
		route.fulfill({ json: current }),
	);
	await page.route("**/_hubuum-bff/classes/1/objects?*", (route) =>
		route.fulfill({
			json: [current, { ...objects[1], data: { metrics: { metric_1: 1 } } }],
		}),
	);
	await page.getByRole("button", { name: "Preview web-01" }).click();
	const preview = page.getByRole("dialog", { name: "Resource preview" });
	const nav = preview
		.getByRole("button", { name: "Close preview" })
		.locator("..");
	const heading = preview.getByRole("heading", { name, exact: true });
	const toggle = preview.getByRole("switch", { name: "What’s unusual?" });
	const properties = preview.getByRole("region", { name: "Object properties" });
	const identity = properties.getByText("identity", { exact: true });
	await expect(identity).toBeVisible();
	await expect(toggle).toHaveAttribute(
		"aria-controls",
		(await properties.getAttribute("id")) ?? "",
	);
	for (const width of [1280, 390]) {
		await page.setViewportSize({ width, height: 740 });
		await expect(preview).toHaveAttribute("aria-modal", String(width === 390));
		await preview.evaluate((panel) => panel.scrollTo(0, 900));
		await expect(preview.locator("header")).not.toBeInViewport();
		await expect(heading).toBeInViewport({ ratio: 0.99 });
		await expect(toggle).toBeInViewport({ ratio: 0.99 });
		const bottom = await nav.evaluate(
			(el) => el.getBoundingClientRect().bottom,
		);
		for (const control of [heading, toggle]) {
			const top = await control.evaluate(
				(el) => el.getBoundingClientRect().top,
			);
			expect(top).toBeGreaterThanOrEqual(bottom - 1);
			expect(top).toBeLessThan(bottom + 40);
		}
		await toggle.click();
		await expect(identity).toBeHidden();
		await expect(properties.locator(".preview-property-count")).toHaveText(
			"59",
		);
		await expect(heading).toBeInViewport();
		expect(await preview.evaluate((panel) => panel.scrollTop)).toBeGreaterThan(
			400,
		);
		await toggle.click();
		await expect(identity).toBeVisible();
		await expect(properties.locator(".preview-property-count")).toHaveText(
			"63",
		);
	}
});

for (const scenario of [
	{
		name: "the comparison fails",
		response: { status: 503 },
		message: "Class sample unavailable",
		visible: true,
	},
	{
		name: "there are no peers",
		response: { json: [objects[0]] },
		message: "No other objects to compare",
		visible: true,
	},
	{
		name: "all values are shared",
		response: { json: [objects[0], { ...objects[0], id: 2 }] },
		message: "No unusual properties",
		visible: false,
	},
]) {
	test(`Peek explains the property list when ${scenario.name}`, async ({
		page,
	}) => {
		await page.emulateMedia({ reducedMotion: "reduce" });
		await page.getByRole("button", { name: "Preview web-01" }).click();
		const properties = page.getByRole("region", { name: "Object properties" });
		const toggle = page.getByRole("switch", { name: "What’s unusual?" });
		const os = properties.getByRole("button", { name: "Fedora" });
		await expect(os).toBeVisible();
		await page.route("**/_hubuum-bff/classes/1/objects?*", (route) =>
			route.fulfill(scenario.response),
		);
		await toggle.click();
		await expect(properties.getByRole("status")).toContainText(
			scenario.message,
		);
		await expect(os).toBeVisible({ visible: scenario.visible });
		await expect(properties.locator(".preview-property-count")).toHaveText(
			scenario.visible ? "4" : "0",
		);
		await toggle.click();
		await expect(os).toBeVisible();
	});
}

test("switching inventory layouts keeps the selected row, trail and column choices", async ({
	page,
}) => {
	const table = page.getByRole("table", { name: "Objects", exact: true });
	const layout = page.getByRole("group", { name: "Inventory layout" });
	const mode = (name: string) => layout.getByRole("button", { name });
	const columns = new URL(page.url()).searchParams.get("columns");
	await expect(mode("Workbench")).toHaveAttribute("aria-pressed", "true");
	await page.getByRole("button", { name: "Preview web-02" }).click();
	const peek = page.getByRole("dialog", { name: "Resource preview" });
	await expect(peek).toHaveAttribute("aria-modal", "false");
	await expect(table).toBeVisible();
	await peek.getByRole("button", { name: "Expand" }).click();
	await expect(table).toBeHidden();
	await peek.getByRole("button", { name: "Dock" }).click();
	await mode("Ledger").click();
	await expect(table.getByRole("heading", { name: "web-02" })).toBeVisible();
	await peek.getByRole("button", { name: "JSON" }).click();
	await expect(peek).toContainText('"Memory": 32');
	await mode("Trail").click();
	const map = page.getByRole("region", { name: "Direct connections" });
	await expect(table).toBeHidden();
	await map.getByRole("button", { name: /db-03 object/ }).click();
	await expect(page.getByRole("heading", { name: "db-03" })).toBeVisible();
	await expect(
		page.getByRole("navigation", { name: "Investigation trail" }),
	).toContainText("web-02");
	await page.goBack();
	await expect(table.getByRole("heading", { name: "db-03" })).toBeVisible();
	await mode("Workbench").click();
	await peek.getByRole("button", { name: /Back/ }).click();
	await expect(peek.getByRole("heading", { name: "web-02" })).toBeVisible();
	expect(new URL(page.url()).searchParams.get("columns")).toBe(columns);
});

test("a linked Trail starts at the first result and works on a phone", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto("/objects?classId=1&layout=trail");
	const map = page.getByRole("region", { name: "Direct connections" });
	await expect(map).toContainText("web-01");
	await map.getByRole("button", { name: /web-02 object/ }).click();
	await expect(page.getByRole("heading", { name: "web-02" })).toBeVisible();
	const select = page.getByRole("combobox", { name: "Inventory layout" });
	await select.selectOption("ledger");
	await expect(
		page.getByRole("dialog").getByRole("heading", { name: "web-02" }),
	).toBeVisible();
	expect(
		await page.evaluate(() => document.body.scrollWidth <= innerWidth),
	).toBe(true);
	await select.selectOption("workbench");
	await expect(
		page.getByRole("dialog", { name: "Resource preview" }),
	).toHaveAttribute("aria-modal", "true");
	await page.keyboard.press("Escape");
	await expect(
		page.getByRole("button", { name: "Preview web-01" }),
	).toBeVisible();
});

test("palette previews match both Workbench modes and keep the selected mode", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await page.goto("/account/appearance");
	const group = page.getByRole("group", { name: "Atmosphere", exact: true });
	const options = group.getByRole("button");
	const root = page.locator("html");
	await expect(options).toHaveCount(7);
	const readPalette = (locator: Locator) =>
		locator.evaluateAll((elements) =>
			elements.map((el) => {
				const style = getComputedStyle(el);
				return {
					palette: el.getAttribute("data-atmosphere"),
					mode: el.getAttribute("data-theme"),
					nav: style.getPropertyValue("--theme-nav-bg"),
					surface: style.getPropertyValue("--theme-card"),
					text: style.getPropertyValue("--theme-ink"),
					accent: style.getPropertyValue("--theme-accent"),
					selected: style.getPropertyValue("--theme-accent-soft"),
					headings: style.getPropertyValue("--font-display"),
				};
			}),
		);
	const samples = group.locator("svg[data-theme]");
	await expect(samples).toHaveCount(14);
	const defaults = await readPalette(samples);
	for (const mode of ["Light", "Dark"]) {
		const toggle = page.getByRole("button", { name: mode, exact: true });
		await toggle.click();
		await expect(root).toHaveAttribute("data-theme", mode.toLowerCase());
		for (const option of await options.all()) {
			const sample = option.locator(`svg[data-theme="${mode.toLowerCase()}"]`);
			const expected = await readPalette(sample);
			// Even a click on the opposite mode changes only the palette.
			await option
				.getByText(mode === "Light" ? "Dark" : "Light", { exact: true })
				.click();
			await expect(option).toHaveAttribute("aria-pressed", "true");
			await expect(toggle).toHaveAttribute("aria-pressed", "true");
			await expect.poll(() => readPalette(root)).toEqual(expected);
			const results = await new AxeBuilder({ page })
				.include(".appearance-atmosphere-fieldset")
				.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
				.analyze();
			expect(results.violations).toEqual([]);
		}
	}
	await page.getByLabel("Action color", { exact: true }).fill("#000000");
	await page.getByLabel("Navigation color", { exact: true }).fill("#ffffff");
	await page.getByRole("combobox", { name: "Headings" }).selectOption("sans");
	await expect(root).toHaveAttribute("data-headings", "sans");
	expect(await readPalette(samples)).toEqual(defaults);

	await page.setViewportSize({ width: 320, height: 700 });
	await page.getByRole("button", { name: "120%" }).click();
	await expect(root).toHaveAttribute("data-font-size", "120");
	await options.first().press("Space");
	await expect(options.first()).toHaveAttribute("aria-pressed", "true");
	await expect(
		page.getByRole("button", { name: "Dark", exact: true }),
	).toHaveAttribute("aria-pressed", "true");
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
});

test("personal touches and default layout survive refresh independently of the palette", async ({
	page,
}) => {
	await page.goto("/account/appearance");
	const button = (name: string) =>
		page.getByRole("button", { name, exact: true });
	for (const name of ["Cobalt", "Ember", "Canopy"]) {
		await button(name).click();
		await expect(page.locator("html")).toHaveAttribute(
			"data-atmosphere",
			name.toLowerCase(),
		);
	}
	await button("Dark").click();
	await expect(
		page.getByLabel("Navigation color", { exact: true }),
	).toHaveValue("#0c302c");
	await button("Ledger").click();
	await page.getByLabel("Action color", { exact: true }).fill("#000000");
	await page.getByLabel("Navigation color", { exact: true }).fill("#ffffff");
	await page.getByRole("combobox", { name: "Headings" }).selectOption("serif");
	await page.getByRole("slider", { name: /Corner radius/ }).press("Home");
	await page.getByRole("checkbox", { name: "Alternate row shading" }).check();
	await page.reload();
	const root = page.locator("html");
	await expect(root).toHaveAttribute("data-striped", "");
	await expect(root).toHaveAttribute("data-headings", "serif");
	await expect(root).toHaveCSS("--accent", "#b8b8b8");
	await expect(page.locator("body")).toHaveCSS("--radius", "0px");
	await button("Light").click();
	await expect(root).toHaveCSS("--accent", "#000000");
	await button("Reset personal touches").click();
	await expect(root).not.toHaveAttribute("data-striped", "");
	await expect(root).toHaveCSS("--accent", "#115b48");
	await page.goto("/classes");
	await expect(button("Ledger")).toHaveAttribute("aria-pressed", "true");
	await button("Preview Servers").click();
	await expect(
		page.getByRole("table").getByRole("heading", { name: "Servers" }),
	).toBeVisible();
	await page.goto("/collections?layout=workbench");
	await expect(button("Workbench")).toHaveAttribute("aria-pressed", "true");
	await button("Preview Operations").click();
	await expect(
		page.getByRole("dialog", { name: "Resource preview" }),
	).toBeVisible();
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
	await expect(
		dialog.getByRole("switch", { name: "What’s unusual?" }),
	).toHaveCount(0);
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
	await page.reload();
	await expect(page.getByRole("button", { name: "Cards" })).toBeVisible();
});

test("object sections group fields and retain full paths for edits and array searches", async ({
	page,
}) => {
	await page.route(`**${api}/classes/1/1?include=computed`, (route) =>
		route.fulfill({
			json: {
				...objects[0],
				data: {
					hardware: { model: "Rack", cores: 32 },
					interfaces: Array.from({ length: 8 }, (_, i) => ({
						name: `eth${i}`,
					})),
				},
			},
		}),
	);
	await page.route(`**${api}/remote-targets?*`, (route) =>
		route.fulfill({ json: [] }),
	);
	await page.goto("/objects/1/1");
	const nav = page.getByRole("navigation", { name: "Object sections" });
	await expect(nav.getByRole("link", { name: /Data fields 10/ })).toBeVisible();
	const data = page.getByRole("region", { name: "Data fields", exact: true });
	await expect(data.getByText("hardware", { exact: true })).toBeVisible();
	await data.getByRole("button", { name: /Edit hardware\.cores\./ }).click();
	await expect(page.getByLabel("Value for hardware.cores")).toBeVisible();
	await page.keyboard.press("Escape");
	const array = data.getByRole("button", {
		name: /Open interfaces in the array inspector/,
	});
	await expect(array).toBeVisible();
	const search = data.getByLabel("Filter object data fields");
	await search.fill("interfaces[3]");
	await expect(
		data.getByRole("button", { name: "eth3", exact: true }),
	).toBeVisible();
	await expect(array).toBeHidden();
	await nav.getByRole("button", { name: "Focus one section" }).click();
	await nav.getByRole("link", { name: "Computed values" }).click();
	await expect(data).toBeHidden();
	await nav.getByRole("link", { name: /Data fields/ }).click();
	await expect(search).toHaveValue("interfaces[3]");
	await nav.getByRole("button", { name: "Show all sections" }).click();
	await search.clear();
	await expect(array).toBeVisible();
	await nav.getByRole("link", { name: "Computed values" }).click();
	await expect(
		page.getByRole("heading", { name: "Computed values" }),
	).toBeInViewport();
	await expect(page.locator("#remote-invocations")).toContainText(
		"0 available",
	);
	await expect(page.getByLabel("Search invocations")).toHaveCount(0);
});

test("collection sections show access first and keep move and permission changes optional", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1280, height: 720 });
	await page.route(`**${api}/collections/7`, (route) =>
		route.fulfill({ json: { ...collection, parent_collection_id: 1 } }),
	);
	for (const path of [
		"ancestors",
		"children",
		"permissions/effective/principal/*",
	]) {
		await page.route(`**${api}/collections/7/${path}`, (route) =>
			route.fulfill({ json: [] }),
		);
	}
	await page.route(`**${api}/collections/7/permissions`, (route) =>
		route.fulfill({
			json: {
				permissions: [
					{
						...base,
						id: 4,
						group_id: 2,
						collection_id: 7,
						has_read_collection: true,
					},
				],
			},
		}),
	);
	await page.route(`**${api}/remote-targets?*`, (route) =>
		route.fulfill({
			json: [
				{
					...base,
					id: 1,
					collection_id: 7,
					name: "Check inventory",
					method: "GET",
					enabled: true,
					allowed_subject_types: ["collection"],
				},
			],
		}),
	);
	await page.goto("/collections/7");
	const nav = page.getByRole("navigation", { name: "Collection sections" });
	await expect(nav).toBeVisible();
	await expect(
		page.getByRole("heading", { name: "Effective permissions for you" }),
	).toBeInViewport();
	const parent = page.getByLabel("Move under parent");
	await expect(parent).toBeHidden();
	await page
		.getByText("Move collection", { exact: true })
		.filter({ visible: true })
		.click();
	await expect(parent).toBeVisible();
	await nav.getByRole("link", { name: /Direct permissions/ }).click();
	await page.route(`**${api}/iam/groups?*`, (route) =>
		route.fulfill({
			json: [
				{ id: 2, identity_scope: "local", groupname: "Ops", description: "" },
				{ id: 3, identity_scope: "campus", groupname: "Ops", description: "" },
			],
		}),
	);
	await page.getByRole("button", { name: "Add group permissions" }).click();
	const directory = page.getByRole("combobox", {
		name: "Group to grant permissions",
	});
	await directory.fill("Ops");
	const options = page.getByRole("listbox", {
		name: "Group to grant permissions search results",
	});
	await expect(options.getByRole("option")).toHaveCount(1);
	const groupOption = options.getByRole("option", { name: /campus\/Ops.*#3/ });
	await expect(groupOption).toBeInViewport({ ratio: 1 });
	await groupOption.click();
	await expect(directory).toHaveValue("campus/Ops");
	const grant = page.getByRole("button", { name: "Grant all", exact: true });
	await expect(grant).toBeEnabled();
	await directory.clear();
	await expect(grant).toBeDisabled();
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await page.getByText("Edit permissions", { exact: true }).click();
	const access = page.getByRole("button", {
		name: "Read collection",
		exact: true,
	});
	await expect(access).toHaveAttribute("aria-pressed", "true");
	await access.click();
	await expect(access).toHaveAttribute("aria-pressed", "false");
	await page.getByRole("button", { name: "Cancel", exact: true }).click();
	await expect(access).toHaveAttribute("aria-pressed", "true");
	await nav.getByRole("link", { name: "Remote invocations" }).click();
	const search = page.getByLabel("Search invocations");
	await search.fill("missing target");
	await expect(
		page.getByText("No invocations match your search."),
	).toBeVisible();
	await search.clear();
	await expect(
		page.getByRole("heading", { name: "Check inventory" }),
	).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(
		page.getByRole("button", { name: "Edit collection", exact: true }),
	).toHaveCount(1);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
});

test("relation filters and export query controls line up and wrap on phones", async ({
	page,
}) => {
	await page.route(`**${api}/relations/classes*`, (route) =>
		route.fulfill({ json: [] }),
	);
	await page.goto("/relations/classes?fromClassId=1");
	const from = page.getByRole("combobox", { name: "From class" });
	const to = page.getByRole("combobox", { name: "To class" });
	const clear = page.getByRole("button", { name: "Clear filters" });
	await expect(clear).toBeVisible();
	const edges = async (control: typeof clear) =>
		control.evaluate((el) => {
			const rect = el.getBoundingClientRect();
			return [Math.round(rect.top), Math.round(rect.bottom)];
		});
	expect(await edges(from)).toEqual(await edges(to));
	expect(await edges(clear)).toEqual(await edges(to));
	await clear.click();
	await expect(from).toHaveValue("");
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(
		page.getByRole("button", { name: "New class relation" }),
	).toBeVisible();
	expect(await edges(from)).toEqual(await edges(to));
	await page.goto("/exports");
	await page.getByRole("tab", { name: /One-off/ }).click();
	await expect(
		page.getByRole("heading", { name: "Latest result" }),
	).toBeInViewport();
	await page.getByText("Filters and sorting", { exact: true }).click();
	await page.getByRole("button", { name: "Add filter", exact: true }).click();
	await expect(page.getByLabel("Filter operator")).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= innerWidth,
		),
	).toBe(true);
	await page.setViewportSize({ width: 1280, height: 720 });
	const remove = page.getByRole("button", { name: "Remove", exact: true });
	for (const label of ["Filter field", "Filter operator", "Filter value"]) {
		expect(await edges(page.getByLabel(label, { exact: true }))).toEqual(
			await edges(remove),
		);
	}
});

test("dragging a Workbench divider restores proportions per view across reloads and sheets", async ({
	page,
}) => {
	const button = (name: string) =>
		page.getByRole("button", { name, exact: true });
	const divider = page.getByRole("separator", { name: "Resize preview" });
	const preview = page.getByRole("dialog", { name: "Resource preview" });
	const width = () =>
		preview.evaluate((dialog) => dialog.getBoundingClientRect().width);
	const share = () => divider.getAttribute("aria-valuenow");
	await button("Preview web-01").click();
	await expect(divider).toBeVisible();
	const initial = await width();
	const start = await divider.boundingBox();
	if (!start) throw new Error("Missing divider");
	const x = start.x + start.width / 2;
	const y = start.y + 90;
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x - 140, y, { steps: 5 });
	await expect
		.poll(async () => Math.abs((await width()) - initial - 140))
		.toBeLessThan(2);
	await page.keyboard.press("Escape");
	await page.mouse.up();
	await expect.poll(width).toBeCloseTo(initial, 0);

	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x - 140, y, { steps: 5 });
	await page.mouse.up();
	await expect
		.poll(async () => Math.abs((await width()) - initial - 140))
		.toBeLessThan(2);
	const saved = await share();
	await button("Expand").click();
	await expect(divider).toBeHidden();
	await page.reload();
	await button("Preview web-02").click();
	await button("Dock").click();
	await expect.poll(share).toBe(saved);
	await expect
		.poll(async () => Math.abs((await width()) - initial - 140))
		.toBeLessThan(2);
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(preview).toHaveAttribute("aria-modal", "true");
	await expect(divider).toBeHidden();
	await page.setViewportSize({ width: 1260, height: 800 });
	await expect.poll(share).toBe(saved);

	await page.goto("/classes");
	await button("Preview Servers").click();
	await expect(divider).toBeVisible();
	expect(await share()).not.toBe(saved);
	await divider.press("End");
	await expect.poll(share).toBe(await divider.getAttribute("aria-valuemax"));
	await divider.press("Home");
	await expect.poll(share).toBe(await divider.getAttribute("aria-valuemin"));
	await divider.press("Enter");
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto("/objects?classId=1");
	await button("Preview web-01").click();
	await expect.poll(share).toBe(saved);
	await divider.dblclick();
	await expect.poll(width).toBeCloseTo(initial, 0);
});

test("remembers inventory layout without saving linked or historical overrides", async ({
	page,
}) => {
	const button = (name: string) =>
		page.getByRole("button", { name, exact: true });
	const selected = (name: string) =>
		expect(button(name)).toHaveAttribute("aria-pressed", "true");
	await button("Ledger").click();
	await selected("Ledger");
	await page.goBack();
	await selected("Workbench");
	await page.goto("/objects?classId=1");
	await selected("Ledger");
	await page.goto("/collections");
	await selected("Workbench");
	await button("Trail").click();
	await page.goto("/objects?classId=1&layout=trail");
	await selected("Trail");
	await expect(
		page.getByRole("region", { name: "Direct connections" }),
	).toBeVisible();
	await page.keyboard.press("Escape");
	await selected("Workbench");
	await page.goto("/objects?classId=1");
	await selected("Ledger");
	await page.goto("/collections");
	await selected("Trail");
	await page.goto("/account/appearance");
	await button("Reset all view layouts").click();
	await expect(button("Reset all view layouts")).toBeDisabled();
	await page.goto("/objects?classId=1");
	await selected("Workbench");
});

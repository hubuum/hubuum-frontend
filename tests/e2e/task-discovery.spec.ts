import { createHash } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import type { TaskResponse } from "../../src/lib/api/generated/models";

const prefix = "/_hubuum-bff/hubuum/api/v1";
const timestamp = "2026-09-15T12:00:00Z";
function task(overrides: Partial<TaskResponse> = {}): TaskResponse {
	return {
		id: 700,
		kind: "export",
		status: "queued",
		created_at: timestamp,
		progress: {
			total_items: 10,
			processed_items: 0,
			success_items: 0,
			failed_items: 0,
		},
		links: { task: "/api/v1/tasks/700", events: "/api/v1/tasks/700/events" },
		unattempted_items: 10,
		...overrides,
	};
}

async function openTask(page: Page, current: () => TaskResponse) {
	await page.route(`**${prefix}/tasks/700`, (route) =>
		route.fulfill({ json: current() }),
	);
	await page.route(`**${prefix}/tasks/700/events?*`, (route) =>
		route.fulfill({ json: [] }),
	);
	await page.goto("/tasks/700");
	await expect(page.getByRole("heading", { name: /task #700/i })).toBeVisible();
}

test.describe("task discovery", () => {
	test.skip(
		!process.env.E2E_USERNAME || !process.env.E2E_PASSWORD,
		"Requires the disposable authenticated test stack.",
	);
	test.beforeEach(async ({ page }) => {
		await page.goto("/login");
		await expect(
			page.getByRole("form", { name: "Login form" }),
		).not.toHaveAttribute("data-provider-discovery", "loading");
		const scope = page.locator("#identity-scope");
		if (await page.locator("select#identity-scope").isVisible())
			await scope.selectOption("local");
		else if ((await scope.getAttribute("type")) !== "hidden")
			await scope.fill("local");
		await page.getByLabel("Username").fill(process.env.E2E_USERNAME ?? "");
		await page
			.getByLabel("Password", { exact: true })
			.fill(process.env.E2E_PASSWORD ?? "");
		await page.getByRole("button", { name: "Enter workspace" }).click();
		await page.waitForURL("**/app");
	});

	test("a native backup download preserves the advertised bytes", async ({
		page,
	}) => {
		test.skip(
			process.env.E2E_QUERY_USAGE_LIVE !== "1",
			"Creates a backup on the disposable stack.",
		);
		await page.goto("/admin/backups");
		const submitted = page.waitForResponse(
			(response) =>
				response.url().endsWith(prefix + "/backups") &&
				response.request().method() === "POST",
		);
		await page
			.getByRole("button", { name: "Create backup", exact: true })
			.click();
		const response = await submitted;
		expect(response.status()).toBe(202);
		const { id } = (await response.json()) as TaskResponse;
		const card = page
			.getByRole("article")
			.filter({ has: page.getByText("Backup #" + id, { exact: true }) });
		const link = card.getByRole("link", { name: "Download JSON" });
		await expect(link).toBeVisible({ timeout: 30000 });
		const expected = await card.locator("strong[title]").getAttribute("title");
		expect(expected).toMatch(/^[a-f0-9]{64}$/);
		const download = page.waitForEvent("download");
		await link.click();
		const file = await download;
		expect(file.suggestedFilename()).toBe("hubuum-backup-" + id + ".json");
		const hash = createHash("sha256");
		for await (const chunk of await file.createReadStream()) hash.update(chunk);
		expect(await file.failure()).toBeNull();
		expect(hash.digest("hex")).toEqual(expected);
		await file.delete();
	});

	test("a saved UUID opens the restored task and pages its history and receipts only on demand", async ({
		page,
	}) => {
		const identity = "00000000-0000-4000-8000-000000000001";
		const restored = {
			...task({ kind: "import", status: "succeeded" }),
			task_identity: identity,
		};
		const requests: string[] = [];
		await page.route(`**${prefix}/tasks?*`, (route) => {
			const query = new URL(route.request().url()).searchParams;
			if (query.get("task_identity") !== identity)
				return route.fulfill({ json: [] });
			requests.push("lookup");
			expect(query.get("limit")).toBe("1");
			return route.fulfill({ json: [restored] });
		});
		for (const endpoint of ["tasks/700", "imports/700"]) {
			await page.route(`**${prefix}/${endpoint}`, (route) => {
				requests.push("redundant");
				return route.fulfill({ json: restored });
			});
		}
		for (const endpoint of ["tasks/700/events", "imports/700/results"]) {
			await page.route(`**${prefix}/${endpoint}?*`, (route) => {
				const query = new URL(route.request().url()).searchParams;
				const cursor = query.get("cursor");
				requests.push(endpoint + (cursor ?? ""));
				expect(query.get("sort")).toBe("id.desc");
				expect(query.get("include_total")).toBe("false");
				expect(
					route.request().headers()["x-hubuum-expected-task-identity"],
				).toBe(identity);
				return route.fulfill({
					headers: cursor ? {} : { "x-next-cursor": "older" },
					json: [
						{
							id: cursor ? 1 : 2,
							task_id: 700,
							event_type: "progress",
							created_at: timestamp,
							message: cursor ? "Older event" : "Recent event",
							item_ref: cursor ? "Older receipt" : "Recent receipt",
							entity_kind: "objects",
							action: "create",
							outcome: "succeeded",
						},
					],
				});
			});
		}
		await page.goto(`/tasks/${identity}`);
		await expect(page.getByText("Recent event")).toBeVisible();
		await expect(page.getByText("Recent receipt")).toBeVisible();
		expect(requests.sort()).toEqual([
			"imports/700/results",
			"lookup",
			"tasks/700/events",
		]);
		await page
			.getByRole("article")
			.filter({ hasText: "Lifecycle events" })
			.getByRole("button", { name: "Next page" })
			.click();
		await expect(page.getByText("Older event")).toBeVisible();
		await expect(page.getByText("Recent receipt")).toBeVisible();
		await page
			.getByRole("article")
			.filter({ hasText: "Import results" })
			.getByRole("button", { name: "Next page" })
			.click();
		await expect(page.getByText("Older receipt")).toBeVisible();
		await expect(page.getByText("Older event")).toBeVisible();
		expect(requests).toHaveLength(5);
	});

	test("a one-off export offers a download before any preview read", async ({
		page,
	}) => {
		const identity = "00000000-0000-4000-8000-000000000001";
		const result = {
			...task({ status: "succeeded" }),
			task_identity: identity,
			details: {
				export: {
					output_url: "/api/v1/exports/700/output",
					output_available: true,
					output_expired: false,
					truncated: true,
					warning_count: 2,
					output_content_type: "text/csv",
				},
			},
		};
		let reads = 0;
		await page.route(`**${prefix}/exports`, (route) =>
			route.fulfill({ status: 202, json: result }),
		);
		await page.route(`**${prefix}/exports/700/output`, (route) => {
			reads++;
			expect(route.request().headers()["x-hubuum-expected-task-identity"]).toBe(
				identity,
			);
			return route.fulfill({ status: 404, json: {} });
		});
		await page.goto("/exports?view=one-off");
		await page.getByRole("button", { name: "Run export", exact: true }).click();
		await expect(page.getByText("2 warning(s)", { exact: true })).toBeVisible();
		await expect(
			page.getByText("Truncated by backend", { exact: true }),
		).toBeVisible();
		const download = page.getByRole("link", { name: "Download full result" });
		await expect(download).toHaveAttribute(
			"href",
			`${prefix}/exports/700/output?download=1&expected_task_identity=${identity}`,
		);
		expect(reads).toBe(0);
		await page.getByRole("button", { name: "Preview", exact: true }).click();
		await expect(
			page
				.getByRole("alert")
				.filter({ hasText: "unavailable or inaccessible" }),
		).toBeVisible();
		await expect(download).toBeVisible();
		expect(reads).toBe(1);
	});

	test("unresolved backup submissions require a deliberate retry or replacement key", async ({
		page,
	}) => {
		const keys: string[] = [];
		await page.route(`**${prefix}/backups`, (route) => {
			keys.push(route.request().headers()["idempotency-key"]);
			return route.fulfill({
				status: 503,
				json: { message: "Submission outcome unavailable." },
			});
		});
		await page.goto("/admin/backups");
		const submit = page.getByRole("button", {
			name: "Create backup",
			exact: true,
		});
		await submit.click();
		await expect(
			page.getByText("Submission outcome unavailable."),
		).toBeVisible();
		await page.reload();
		await submit.click();
		await page.getByRole("button", { name: "Cancel", exact: true }).click();
		expect(keys).toHaveLength(1);
		await submit.click();
		await page.getByRole("button", { name: "Retry with the same key" }).click();
		await expect.poll(() => keys.length).toBe(2);
		expect(keys[1]).toBe(keys[0]);
		await submit.click();
		await page.getByRole("button", { name: "Start new work" }).click();
		await expect.poll(() => keys.length).toBe(3);
		expect(keys[2]).not.toBe(keys[0]);
	});

	test("waiting work keeps its stable lookup across a reload", async ({
		page,
	}) => {
		const identity = "00000000-0000-4000-8000-000000000001";
		const waiting = {
			...task(),
			kind: "archive_query",
			status: "waiting",
			acknowledged: false,
			archive_result: { state: "unknown" },
			task_identity: identity,
			progress: {
				...task().progress,
				total_items: 0,
				processed_items: 8,
				observation: {
					phase: "waiting",
					wait_reason: "awaiting_resume",
					wait_operation: "archive_retrieval",
					updated_at: timestamp,
				},
			},
		};
		await page.route(`**${prefix}/config/lifecycle`, (route) =>
			route.fulfill({ json: { task_discovery: "available" } }),
		);
		await page.route(`**${prefix}/tasks?*`, (route) =>
			route.fulfill({ json: [waiting] }),
		);
		await openTask(page, () => waiting as TaskResponse);
		await page.reload();
		await expect(page.getByText(/Waiting for archived data/)).toBeVisible();
		await expect(page.getByText("8 items · total unknown")).toBeVisible();
		await expect(page.getByText("Availability unknown")).toBeVisible();
		const link = page.getByRole("link", { name: "Find task by UUID" });
		await link.focus();
		await link.press("Enter");
		await expect(page).toHaveURL(new RegExp(`task_identity=${identity}`));
		await expect(page.getByLabel("Task UUID")).toHaveValue(identity);
	});

	test("a bookmarked UUID search explains unavailable discovery and can be cleared", async ({
		page,
	}) => {
		const identity = "00000000-0000-4000-8000-000000000001";
		const requests: string[] = [];
		await page.route(`**${prefix}/config/lifecycle`, (route) =>
			route.fulfill({ status: 403, json: {} }),
		);
		await page.route(`**${prefix}/tasks?*`, (route) => {
			requests.push(route.request().url());
			return route.fulfill({ json: [] });
		});
		await page.goto(`/tasks?scope=all&task_identity=${identity}`);
		const form = page.getByRole("form", { name: "Task search" });
		await expect(form.getByRole("alert")).toContainText("unauthorized");
		await form.getByRole("button", { name: "Clear task filters" }).click();
		await expect(page.getByText("No tasks match these filters.")).toBeVisible();
		expect(requests.some((url) => url.includes("task_identity"))).toBe(false);
	});

	test("Home keeps task activity without listing or requesting failed tasks separately", async ({
		page,
	}) => {
		const filters: (string | null)[] = [];
		await page.route(`**${prefix}/tasks?*`, (route) => {
			const params = new URL(route.request().url()).searchParams;
			filters.push(params.get("status"));
			const submitted_by = Number(params.get("submitted_by"));
			return route.fulfill({
				json: [
					task({
						submitted_by,
						status: "failed",
						created_at: "2020-01-01T00:00:00Z",
						finished_at: "2020-01-01T00:00:01Z",
					}),
					task({ submitted_by, id: 701, status: "running" }),
				],
			});
		});
		await page.reload();
		const trigger = page.getByRole("button", { name: "Task activity" });
		await expect(trigger).toHaveText("1");
		await page.getByText("Customize home", { exact: true }).click();
		await expect(
			page.getByRole("checkbox", { name: "Continue working" }),
		).toBeVisible();
		await expect(
			page.getByText("Needs attention", { exact: true }),
		).toHaveCount(0);
		expect(filters).not.toContain("failed");
		await trigger.click();
		await expect(
			page.getByRole("link", { name: /failed.*export #700/ }),
		).toBeVisible();
		await page.getByRole("link", { name: "Open tasks" }).click();
		await expect(page.getByRole("form", { name: "Task search" })).toBeVisible();
	});

	test("searches on the server and preserves filters through pagination, reload and back", async ({
		page,
	}) => {
		const requests: URLSearchParams[] = [];
		await page.route(`**${prefix}/tasks?*`, (route) => {
			const params = new URL(route.request().url()).searchParams;
			requests.push(params);
			return route.fulfill({
				json: [
					task({
						id: params.has("cursor") ? 699 : 700,
						status: "succeeded",
						summary: "Discovery result",
					}),
				],
				headers: params.has("cursor") ? {} : { "x-next-cursor": "older-tasks" },
			});
		});
		await page.goto("/tasks");
		const form = page.getByRole("form", { name: "Task search" });
		await expect(
			page.getByRole("link", { name: "#700", exact: true }),
		).toBeVisible();
		await form.getByLabel("Task scope").selectOption("all");
		await form.getByText("More filters").click();
		await form.getByText("Lifecycle", { exact: true }).click();
		await form
			.getByRole("group", { name: "Task kinds", exact: true })
			.getByLabel("export", { exact: true })
			.check();
		await form
			.getByRole("group", { name: "Task statuses", exact: true })
			.getByLabel("succeeded", { exact: true })
			.check();
		await form
			.getByLabel("Completed tasks", { exact: true })
			.selectOption("true");
		await form.getByText("Export and output", { exact: true }).click();
		await form
			.getByLabel("Export has warnings", { exact: true })
			.selectOption("false");
		await form
			.getByLabel("Export truncated", { exact: true })
			.selectOption("false");
		await form.getByLabel("Output state").selectOption("expired");
		await form.getByRole("button", { name: "Apply task filters" }).click();
		await expect
			.poll(() =>
				requests.some(
					(params) =>
						params.get("output_state") === "expired" &&
						params.get("export_truncated") === "false" &&
						!params.has("submitted_by"),
				),
			)
			.toBe(true);
		await page.getByRole("button", { name: "Next page", exact: true }).click();
		await expect(
			page.getByRole("link", { name: "#699", exact: true }),
		).toBeVisible();
		const second = requests.find(
			(params) => params.get("cursor") === "older-tasks",
		);
		expect(second?.get("kind")).toBe("export");
		expect(second?.get("status")).toBe("succeeded");
		expect(second?.get("export_has_warnings")).toBe("false");
		expect(second?.get("include_total")).toBe("false");
		await page.reload();
		await expect(
			form.getByLabel("Export truncated", { exact: true }),
		).toHaveValue("false");
		await page
			.getByRole("button", { name: "Previous page", exact: true })
			.click();
		await expect(
			page.getByRole("link", { name: "#700", exact: true }),
		).toBeVisible();
		await form
			.getByLabel("Export truncated", { exact: true })
			.selectOption("true");
		await form.getByRole("button", { name: "Apply task filters" }).click();
		await expect(page).toHaveURL(/export_truncated=true/);
		expect(new URL(page.url()).searchParams.has("cursor")).toBe(false);
		await page.goBack();
		await expect(
			form.getByLabel("Export truncated", { exact: true }),
		).toHaveValue("false");
		await form.getByRole("button", { name: "Clear task filters" }).click();
		await expect(form.getByLabel("Task scope")).toHaveValue("mine");
		await expect
			.poll(() =>
				requests.some(
					(params) => params.has("submitted_by") && !params.has("kind"),
				),
			)
			.toBe(true);
	});

	test("validates paired fields and remains accessible on mobile", async ({
		page,
	}) => {
		await page.route(`**${prefix}/tasks?*`, (route) =>
			route.fulfill({ json: [] }),
		);
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto("/tasks?scope=all&relation_id=7");
		const form = page.getByRole("form", { name: "Task search" });
		await expect(form).toHaveAttribute("aria-busy", "false");
		await expect(form.getByRole("alert")).toContainText("required together");
		await form
			.getByLabel("Relation type", { exact: true })
			.selectOption("object_relation");
		await form.getByRole("button", { name: "Apply task filters" }).click();
		await expect(form.getByRole("alert")).toHaveCount(0);
		await expect(page.getByText("No tasks match these filters.")).toBeVisible();
		for (const label of [
			"Lifecycle",
			"Time ranges",
			"Export and output",
			"Import",
			"Backup and remote calls",
		])
			await form.getByText(label, { exact: true }).click();
		expect(
			(
				await new AxeBuilder({ page })
					.include('form[aria-label="Task search"]')
					.analyze()
			).violations,
		).toEqual([]);
		expect(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= window.innerWidth,
			),
		).toBe(true);
	});

	test("displays server rejection of incompatible filters", async ({
		page,
	}) => {
		await page.route(`**${prefix}/tasks?*`, (route) =>
			route.fulfill({
				status: 400,
				json: { message: "Filters conflict with task kinds" },
			}),
		);
		await page.goto("/tasks?scope=all&kind=import&class_id=1");
		await expect(
			page.getByText(/Failed to load recent tasks.*Filters conflict/),
		).toBeVisible({ timeout: 15000 });
	});

	const metadataCases: {
		kind: TaskResponse["kind"];
		details: TaskResponse["details"];
		label: string;
		value: string;
	}[] = [
		{
			kind: "import",
			details: {
				import: {
					results_url: "/api/v1/imports/700/results",
					retained: {
						dry_run: false,
						atomicity: "best_effort",
						has_failed_items: null,
					},
				},
			},
			label: "Dry run",
			value: "No",
		},
		{
			kind: "export",
			details: {
				export: {
					output_url: "/api/v1/exports/700/output",
					output_available: false,
					output_expired: true,
					retained: {
						output_state: "expired",
						warning_count: 0,
						truncated: false,
					},
				},
			},
			label: "Retained warning count",
			value: "0",
		},
		{
			kind: "backup",
			details: {
				backup: {
					output_url: "/api/v1/backups/700/output",
					output_available: true,
					output_expired: false,
					retained: { output_state: "available", include_history: false },
				},
			},
			label: "Includes history",
			value: "No",
		},
		{
			kind: "reindex",
			details: { reindex: { class_id: 42, computation_revision: 0 } },
			label: "Computation revision",
			value: "0",
		},
		{
			kind: "schema_validation",
			details: {
				schema_validation: {
					class_id: 42,
					schema_revision: 2,
					work_kind: "impact",
					work_status: "superseded",
					results_url: "/api/v1/classes/42/schema/tasks/700/report",
				},
			},
			label: "Schema work status",
			value: "superseded",
		},
		{
			kind: "remote_call",
			details: {
				remote_call: {
					remote_target_id: 5,
					target: { type: "object", object_id: 8, class_id: 42 },
				},
			},
			label: "Recorded target",
			value: "Object #8 (class #42)",
		},
	];
	for (const entry of metadataCases)
		test(`shows retained ${entry.kind} details`, async ({ page }) => {
			const current = task({ ...entry, status: "succeeded" });
			await page.route(`**${prefix}/imports/700`, (route) =>
				route.fulfill({ json: current }),
			);
			await page.route(`**${prefix}/imports/700/results?*`, (route) =>
				route.fulfill({ json: [] }),
			);
			await openTask(page, () => current);
			const details = page.getByRole("article", {
				name: "Recorded task details",
			});
			await expect(
				details
					.getByText(entry.label, { exact: true })
					.locator("..")
					.getByRole("definition"),
			).toHaveText(entry.value);
			if (entry.kind === "import")
				await expect(
					details
						.getByText("Has failed items", { exact: true })
						.locator("..")
						.getByRole("definition"),
				).toHaveText("Unknown");
			if (entry.kind === "backup")
				await expect(
					page.getByRole("link", { name: "Download backup" }),
				).toHaveAttribute("href", `${prefix}/backups/700/output`);
			if (entry.kind === "export")
				await expect(
					page.getByRole("link", { name: "Open result in new tab" }),
				).toHaveCount(0);
			if (entry.kind === "schema_validation")
				await expect(
					details.getByRole("link", { name: "Open schema report (JSON)" }),
				).toHaveAttribute(
					"href",
					`${prefix}/classes/42/schema/tasks/700/report`,
				);
			expect(
				(
					await new AxeBuilder({ page })
						.include('[aria-labelledby="task-recorded-details"]')
						.analyze()
				).violations,
			).toEqual([]);
		});

	test("does not show output or resource links when details are unavailable", async ({
		page,
	}) => {
		await openTask(page, () => task({ status: "succeeded", details: null }));
		const details = page.getByRole("article", {
			name: "Recorded task details",
		});
		await expect(details).toContainText("Task metadata is unavailable");
		await expect(details.getByRole("link")).toHaveCount(0);
		await expect(
			page.getByRole("link", { name: "Open result in new tab" }),
		).toHaveCount(0);
	});
});

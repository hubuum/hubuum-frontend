import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const username = process.env.E2E_USERNAME;
const password = process.env.E2E_PASSWORD;
const identityScope = process.env.E2E_IDENTITY_SCOPE ?? "local";
const bffPrefix = "/_hubuum-bff/hubuum";
const sessionExpiredMessage =
	"Your session has expired. Sign in again to continue.";

function waitForShellReady(page: Page) {
	// The shell starts its task query after hydration. Register this wait before
	// navigation so browser tests do not click server-rendered controls too early.
	return page.waitForResponse(
		(response) =>
			new URL(response.url()).pathname === `${bffPrefix}/api/v1/tasks` &&
			response.ok(),
	);
}

async function revokeCurrentBackendToken(page: Page) {
	const response = await page.request.post(`${bffPrefix}/api/v1/auth/logout`, {
		headers: { Origin: new URL(page.url()).origin },
	});
	expect(response.status()).toBe(200);
}

test.describe("authenticated workspace", () => {
	test.skip(
		!username || !password,
		"Set E2E_USERNAME and E2E_PASSWORD to run authenticated flows.",
	);

	test.beforeEach(async ({ page }) => {
		await page.goto("/login");
		const provider = page.locator("#identity-scope");
		await expect(
			page.getByRole("form", { name: "Login form" }),
		).not.toHaveAttribute("data-provider-discovery", "loading");
		const providerSelect = page.locator("select#identity-scope");
		if (await providerSelect.isVisible()) {
			await providerSelect.selectOption(identityScope);
		} else if ((await provider.getAttribute("type")) !== "hidden") {
			await provider.fill(identityScope);
		}
		await page.getByLabel("Username").fill(username ?? "");
		await page.getByLabel("Password", { exact: true }).fill(password ?? "");
		const shellReady = waitForShellReady(page);
		await page.getByRole("button", { name: "Enter workspace" }).click();
		await page.waitForURL("**/app");
		await shellReady;
	});

	for (const target of ["slack", "mattermost", "discord"] as const) {
		test(`webhook ${target} setup preserves advanced edits and can clear delivery spacing`, async ({
			page,
		}) => {
			const name = `e2e-${target}-${Date.now()}`;
			let sinkId: number | undefined;
			await page.goto("/admin/events");
			await page
				.getByRole("button", { name: "Create sink", exact: true })
				.click();
			const dialog = page.getByRole("dialog", { name: "Create event sink" });
			await dialog.getByLabel("Name", { exact: true }).fill(name);
			await dialog.getByLabel("Webhook target").selectOption(target);
			await dialog.getByLabel("Webhook URL secret name").fill(`e2e_${target}`);
			await dialog.getByLabel("Enabled", { exact: true }).uncheck();
			if (target === "discord") await expect(dialog).toContainText("wait=true");
			for (const width of [1440, 390]) {
				await page.setViewportSize({ width, height: 900 });
				expect(
					(
						await new AxeBuilder({ page })
							.include('[role="dialog"]')
							.withTags(["wcag2a", "wcag2aa", "wcag21aa"])
							.analyze()
					).violations,
				).toEqual([]);
				expect(
					await page.evaluate(
						() => document.documentElement.scrollWidth <= window.innerWidth,
					),
				).toBe(true);
			}
			const createdResponse = page.waitForResponse(
				(response) =>
					response.url().endsWith("/api/v1/event-sinks") &&
					response.request().method() === "POST",
			);
			await dialog
				.getByRole("button", { name: "Create sink", exact: true })
				.click();
			const response = await createdResponse;
			expect(response.status()).toBe(201);
			const sink = await response.json();
			sinkId = sink.id;
			try {
				expect(sink).toMatchObject({
					kind: "webhook",
					enabled: false,
					secret_ref: null,
					config: { url_secret_ref: `e2e_${target}` },
					delivery_policy: { min_interval_ms: 1000 },
				});
				expect(response.request().postDataJSON()).not.toHaveProperty("target");
				await expect(dialog).not.toBeVisible();
				await page
					.getByRole("row")
					.filter({ hasText: name })
					.getByRole("button", { name: "Edit", exact: true })
					.click();
				const edit = page.getByRole("dialog", { name: "Edit event sink" });
				await expect(edit.getByLabel("Webhook target")).toHaveValue("custom");
				await edit.getByLabel("Webhook target").selectOption("slack");
				const confirmation = page.getByRole("alertdialog", {
					name: "Use Slack defaults?",
				});
				await confirmation
					.getByRole("button", { name: "Cancel", exact: true })
					.click();
				await expect(edit.getByLabel("Webhook target")).toHaveValue("custom");
				await edit.getByText("Delivery policy", { exact: true }).click();
				await edit.getByLabel("Delivery policy JSON").fill("");
				const updatedResponse = page.waitForResponse(
					(result) =>
						result.url().endsWith(`/api/v1/event-sinks/${sinkId}`) &&
						result.request().method() === "PATCH",
				);
				await edit.getByLabel("Name", { exact: true }).fill(`${name}-edited`);
				await edit.getByRole("button", { name: "Save sink" }).click();
				const updated = await updatedResponse;
				expect(updated.status()).toBe(200);
				expect(updated.request().postDataJSON()).not.toHaveProperty(
					"delivery_policy",
				);
				expect(await updated.json()).toMatchObject({
					config: sink.config,
					delivery_policy: sink.delivery_policy,
				});
				await expect(edit).not.toBeVisible();
				await page
					.getByRole("row")
					.filter({ hasText: `${name}-edited` })
					.getByRole("button", { name: "Edit", exact: true })
					.click();
				await edit.getByText("Delivery policy", { exact: true }).click();
				await edit.getByLabel("Delivery policy JSON").fill("null");
				const clearedResponse = page.waitForResponse(
					(result) =>
						result.url().endsWith(`/api/v1/event-sinks/${sinkId}`) &&
						result.request().method() === "PATCH",
				);
				await edit.getByRole("button", { name: "Save sink" }).click();
				const cleared = await clearedResponse;
				expect(cleared.status()).toBe(200);
				expect(await cleared.json()).toMatchObject({
					config: sink.config,
					delivery_policy: { min_interval_ms: null },
				});
				const persisted = await page.request.get(
					`${bffPrefix}/api/v1/event-sinks/${sinkId}`,
				);
				expect(persisted.status()).toBe(200);
				expect(await persisted.json()).toMatchObject({
					delivery_policy: { min_interval_ms: null },
				});
			} finally {
				if (sinkId !== undefined) {
					const deleted = await page.request.delete(
						`${bffPrefix}/api/v1/event-sinks/${sinkId}`,
						{ headers: { Origin: new URL(page.url()).origin } },
					);
					expect(deleted.status()).toBe(204);
				}
			}
		});
	}

	test("webhook subscription uses the sink destination and retains task-kind filters", async ({
		page,
	}) => {
		const suffix = Date.now();
		const headers = { Origin: new URL(page.url()).origin };
		const created = await page.request.post(`${bffPrefix}/api/v1/collections`, {
			headers,
			data: {
				name: `e2e-webhook-${suffix}`,
				description: "Webhook routing test",
				group_id: 1,
			},
		});
		expect(created.status()).toBe(201);
		const collection = await created.json();
		let sinkId: number | undefined;
		let subscriptionId: number | undefined;
		try {
			const response = await page.request.post(
				`${bffPrefix}/api/v1/event-sinks`,
				{
					headers,
					data: {
						name: `e2e-webhook-sink-${suffix}`,
						kind: "webhook",
						config: { url_secret_ref: "e2e_chat" },
						enabled: false,
					},
				},
			);
			expect(response.status()).toBe(201);
			sinkId = (await response.json()).id;
			const grant = await page.request.put(
				`${bffPrefix}/api/v1/event-sinks/${sinkId}/collections/${collection.id}`,
				{ headers },
			);
			expect(grant.status()).toBe(204);
			await page.goto(`/collections/${collection.id}`);
			await page.getByRole("button", { name: "New subscription" }).click();
			const editor = page.locator("form").filter({
				has: page.getByRole("heading", { name: "Create event subscription" }),
			});
			await editor
				.getByLabel("Name", { exact: true })
				.fill(`e2e-subscription-${suffix}`);
			await editor
				.getByRole("combobox", { name: "Event sink", exact: true })
				.selectOption(String(sinkId));
			await editor.getByRole("button", { name: "Continue to events" }).click();
			await editor.getByRole("button", { name: "task", exact: true }).click();
			await editor.getByRole("button", { name: "failed", exact: true }).click();
			await editor.getByRole("button", { name: "Continue to filters" }).click();
			await editor.getByRole("button", { name: "Continue to routing" }).click();
			await expect(editor).toContainText("No subscription URL is needed");
			await expect(
				editor.getByLabel("Webhook URL", { exact: true }),
			).toHaveCount(0);
			await editor.getByRole("button", { name: "Continue to review" }).click();
			const saved = page.waitForResponse(
				(result) =>
					result
						.url()
						.endsWith(`/collections/${collection.id}/event-subscriptions`) &&
					result.request().method() === "POST",
			);
			await editor
				.getByRole("button", { name: "Create subscription", exact: true })
				.click();
			const subscriptionResponse = await saved;
			expect(subscriptionResponse.status()).toBe(201);
			const subscription = await subscriptionResponse.json();
			subscriptionId = subscription.id;
			expect(subscription.routing).toEqual({});
			const patched = await page.request.patch(
				`${bffPrefix}/api/v1/collections/${collection.id}/event-subscriptions/${subscriptionId}`,
				{ headers, data: { filter: { task_kinds: ["import"] } } },
			);
			expect(patched.status()).toBe(200);
			await page.reload();
			await page
				.getByRole("row")
				.filter({ hasText: `e2e-subscription-${suffix}` })
				.getByRole("button", { name: "Edit", exact: true })
				.click();
			const editing = page.locator("form").filter({
				has: page.getByRole("heading", { name: "Edit event subscription" }),
			});
			await editing
				.getByLabel("Name", { exact: true })
				.fill(`e2e-edited-${suffix}`);
			await editing.getByRole("tab", { name: /Review/ }).click();
			await expect(editing).toContainText("task kinds import");
			const updated = page.waitForResponse(
				(result) =>
					result.url().endsWith(`/event-subscriptions/${subscriptionId}`) &&
					result.request().method() === "PATCH",
			);
			await editing
				.getByRole("button", { name: "Save subscription", exact: true })
				.click();
			expect((await (await updated).json()).filter.task_kinds).toEqual([
				"import",
			]);
		} finally {
			if (subscriptionId !== undefined)
				await page.request.delete(
					`${bffPrefix}/api/v1/collections/${collection.id}/event-subscriptions/${subscriptionId}`,
					{ headers },
				);
			if (sinkId !== undefined)
				await page.request.delete(`${bffPrefix}/api/v1/event-sinks/${sinkId}`, {
					headers,
				});
			await page.request.delete(
				`${bffPrefix}/api/v1/collections/${collection.id}`,
				{ headers },
			);
		}
	});

	for (const terminalStatus of ["succeeded", "failed"] as const) {
		test(`queued restore reaches ${terminalStatus} after session expiry`, async ({
			page,
		}) => {
			let status = "validated";
			const stage = {
				id: 987654,
				requested_by_identity_scope: "local",
				requested_by_name: "admin",
				sha256: "a".repeat(64),
				byte_size: 42,
				expires_at: "2099-01-01T00:00:00Z",
				created_at: "2026-09-08T00:00:00Z",
				updated_at: "2026-09-08T00:00:00Z",
				validation: {
					backup_version: 5,
					source_version: "0.0.12",
					total_items: 1,
					includes_history: false,
				},
			};
			await page.route(`**${bffPrefix}/api/v1/restores`, (route) =>
				route.fulfill({
					status: 201,
					json: {
						...stage,
						status,
						restore_capability: "test-restore-capability",
					},
				}),
			);
			await page.route(
				`**${bffPrefix}/api/v1/restores/${stage.id}/status`,
				(route) => {
					expect(route.request().headers()["x-hubuum-restore-capability"]).toBe(
						"test-restore-capability",
					);
					return route.fulfill({
						json: {
							...stage,
							status,
							error:
								status === "failed"
									? "Executor could not restore the backup."
									: null,
						},
					});
				},
			);
			await page.route(
				`**${bffPrefix}/api/v1/restores/${stage.id}/confirm`,
				(route) => {
					status = "confirmed";
					return route.fulfill({ status: 202, json: { ...stage, status } });
				},
			);
			await page.goto("/admin/backups");
			// The initial query starts after hydration; wait before selecting a
			// file so the client can retain the input's change event.
			await expect(
				page.getByRole("button", { name: "Refresh", exact: true }),
			).toBeEnabled();
			await page.getByLabel("Hubuum backup document").setInputFiles({
				name: "backup.json",
				mimeType: "application/json",
				buffer: Buffer.from('{"backup_version":5}'),
			});
			await page.getByRole("button", { name: "Validate and stage" }).click();
			await page
				.getByLabel(/Type REPLACE ALL HUBUUM DATA/)
				.fill("REPLACE ALL HUBUUM DATA");
			await page
				.getByRole("button", { name: "Replace all Hubuum data", exact: true })
				.click();
			await page
				.getByRole("button", { name: "Replace all data", exact: true })
				.click();
			await expect(
				page.getByText("Restore queued or running.", { exact: false }),
			).toBeVisible();
			await expect(
				page.getByRole("heading", { name: "Restore completed" }),
			).toHaveCount(0);
			await expect(
				page.getByRole("button", {
					name: "Replace all Hubuum data",
					exact: true,
				}),
			).toBeDisabled();
			await page.route(`**${bffPrefix}/api/v1/iam/me`, (route) =>
				route.fulfill({ status: 401, json: { message: "Session expired" } }),
			);
			await page.evaluate(async () => {
				await fetch("/_hubuum-bff/hubuum/api/v1/iam/me");
			});
			status = terminalStatus;
			if (terminalStatus === "succeeded") {
				await expect(
					page.getByRole("heading", { name: "Restore completed" }),
				).toBeVisible();
				await expect(
					page.getByRole("link", { name: "Sign in again" }),
				).toBeVisible();
			} else {
				await expect(
					page
						.getByRole("alert")
						.filter({ hasText: "Executor could not restore the backup." }),
				).toBeVisible();
				await expect(
					page.getByRole("heading", { name: "Restore completed" }),
				).toHaveCount(0);
			}
			await expect(page).toHaveURL(/\/admin\/backups$/);
		});
	}

	test("dashboard has no serious accessibility violations", async ({
		page,
	}) => {
		for (const theme of ["light", "dark"]) {
			await page.getByRole("button", { name: /Open account menu for/ }).click();
			await page
				.getByRole("button", {
					name: theme === "light" ? "Light" : "Dark",
					exact: true,
				})
				.click();
			await page.keyboard.press("Escape");
			await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
			for (const width of [1440, 390]) {
				await page.setViewportSize({ width, height: 900 });
				const results = await new AxeBuilder({ page }).analyze();
				expect(
					results.violations.filter((violation) =>
						["serious", "critical"].includes(violation.impact ?? ""),
					),
				).toEqual([]);
			}
		}
	});

	test("mobile search traps and restores focus", async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 844 });
		const shellReady = waitForShellReady(page);
		await page.reload();
		await shellReady;
		const trigger = page.getByRole("button", { name: /Search anything/ });
		await trigger.click();
		const dialog = page.getByRole("dialog", { name: "Search workspace" });
		await expect(dialog).toBeVisible();
		await expect(dialog.getByRole("textbox")).toBeFocused();
		await page.keyboard.press("Escape");
		await expect(dialog).toBeHidden();
		await expect(trigger).toBeFocused();
	});

	test("Escape closes the active account menu and restores focus", async ({
		page,
	}) => {
		const trigger = page.getByRole("button", {
			name: /Open account menu for/,
		});
		await trigger.click();
		await expect(page.getByLabel("User menu")).toBeVisible();

		await page.keyboard.press("Escape");

		await expect(page.getByLabel("User menu")).toBeHidden();
		await expect(trigger).toBeFocused();
	});

	test("an expired backend session returns to login", async ({ page }) => {
		// Revoke immediately before the audit request reaches the backend so
		// its real 401 triggers the redirect without evaluating a departing page.
		await page.route(
			`**${bffPrefix}/api/v1/events?**`,
			async (route) => {
				await revokeCurrentBackendToken(page);
				await route.continue();
			},
			{ times: 1 },
		);
		const expiredResponse = page.waitForResponse(
			(response) =>
				new URL(response.url()).pathname === `${bffPrefix}/api/v1/events` &&
				response.status() === 401,
		);
		await page.goto("/audit", { waitUntil: "domcontentloaded" });
		await expiredResponse;

		await expect(page).toHaveURL(
			/\/login\?error=session_expired&next=%2Faudit$/,
		);
		await expect(
			page.getByRole("alert").filter({ hasText: sessionExpiredMessage }),
		).toHaveText(sessionExpiredMessage);
	});

	test("an expired session on navigation skips the app fallback", async ({
		page,
	}) => {
		const context = page.context();
		const origin = new URL(page.url()).origin;
		await page.close();
		const logoutResponse = await context.request.post(
			"/_hubuum-bff/hubuum/api/v1/auth/logout",
			{ headers: { Origin: origin } },
		);
		expect(logoutResponse.status()).toBe(200);

		const navigationPage = await context.newPage();
		const requestedPaths: string[] = [];
		navigationPage.on("request", (request) => {
			requestedPaths.push(new URL(request.url()).pathname);
		});

		await navigationPage.goto("/admin/users");

		await expect(navigationPage).toHaveURL(
			/\/login\?error=session_expired&next=%2Fadmin%2Fusers$/,
		);
		expect(requestedPaths).not.toContain("/app");
		await expect(
			navigationPage
				.getByRole("alert")
				.filter({ hasText: sessionExpiredMessage }),
		).toHaveText(sessionExpiredMessage);
	});

	test("account menu mirrors the account section tabs", async ({ page }) => {
		await page.goto("/account");
		// The profile query starts after hydration; wait before clicking the
		// server-rendered menu trigger so its event handler is ready.
		await expect(
			page.getByRole("textbox", { name: "Username", exact: true }),
		).toHaveValue(username ?? "");
		const expected = [
			["/account", "Profile", "Identity"],
			["/account/appearance", "Appearance", "Interface"],
			["/account/tokens", "Tokens", "Credentials"],
			["/account/service-accounts", "Service accounts", "Automation"],
			["/account/groups", "Groups", "Membership"],
			["/account/permissions", "Permissions", "Access"],
		];
		const trigger = page.getByRole("button", {
			name: /Open account menu for/,
		});
		await trigger.click();
		const links = page.locator(".menu-navigation-group .menu-nav-item");
		await expect(links).toHaveCount(expected.length);
		expect(
			await links.evaluateAll((elements) =>
				elements.map((element) => [
					element.getAttribute("href"),
					element.querySelector("strong")?.textContent,
					element.querySelector("small")?.textContent,
				]),
			),
		).toEqual(expected);
	});

	test("account groups loads memberships beyond the first 250", async ({
		page,
	}) => {
		const timestamp = "2026-08-30T12:00:00Z";
		const groupRequests: URL[] = [];
		const buildGroup = (id: number, identityScope = "local") => ({
			id,
			groupname: `group-${id}`,
			description: "",
			identity_scope: identityScope,
			managed_by: identityScope,
			revision: 1,
			created_at: timestamp,
			updated_at: timestamp,
		});

		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/iam/me/groups?**",
			async (route) => {
				const requestUrl = new URL(route.request().url());
				groupRequests.push(requestUrl);
				const cursor = requestUrl.searchParams.get("cursor");
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					headers:
						cursor === null
							? { "X-Next-Cursor": "membership-page-2" }
							: undefined,
					body: JSON.stringify(
						cursor === "membership-page-2"
							? [buildGroup(251, "university")]
							: Array.from({ length: 250 }, (_, index) =>
									buildGroup(index + 1),
								),
					),
				});
			},
		);

		await page.goto("/account/groups");
		await expect(page.getByText("251 loaded", { exact: true })).toBeVisible();
		await expect(
			page.getByRole("link", { name: "group-251", exact: true }),
		).toBeVisible();
		await expect(
			page.getByRole("cell", { name: "university", exact: true }).first(),
		).toBeVisible();
		expect(groupRequests).toHaveLength(2);
		expect(groupRequests[0]?.searchParams.get("limit")).toBe("250");
		expect(groupRequests[0]?.searchParams.get("sort")).toBe("id.asc");
		expect(groupRequests[0]?.searchParams.get("include_total")).toBe("false");
		expect(groupRequests[1]?.searchParams.get("cursor")).toBe(
			"membership-page-2",
		);
	});

	test("Data navigation opens scalable class-aware pull-outs", async ({
		page,
	}) => {
		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/classes?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify([
						{
							id: 17,
							name: "Devices",
							description: "Managed devices",
							collection: { id: 3, name: "Infrastructure" },
							validate_schema: false,
							json_schema: null,
						},
					]),
				});
			},
		);

		await page.getByRole("button", { name: "Data", exact: true }).click();

		const classesLink = page.getByRole("link", {
			name: "Classes: define object schemas inside collections",
		});
		await expect(classesLink).toHaveAttribute("href", "/classes");
		await page.getByRole("button", { name: "Show Classes shortcuts" }).click();
		const classPullout = page.getByRole("region", {
			name: "Classes navigation",
		});
		await expect(classPullout.getByText("Class definitions")).toBeVisible();
		await expect(
			classPullout.getByRole("link", { name: "Browse all" }),
		).toHaveCount(0);
		await expect(classPullout.locator('a[href="/classes/17"]')).toContainText(
			"Devices",
		);

		const objectsLink = page.getByRole("link", {
			name: "Objects: manage instances within classes",
		});
		await expect(objectsLink).toHaveAttribute("href", "/objects");
		await page.getByRole("button", { name: "Show Objects shortcuts" }).click();
		const objectPullout = page.getByRole("region", {
			name: "Objects navigation",
		});
		await expect(
			objectPullout.getByRole("link", { name: "Browse all" }),
		).toHaveCount(0);
		await expect(
			objectPullout.locator('a[href="/objects?classId=17"]'),
		).toContainText("Devices");
	});

	test("cursor pagination follows browser Back and Forward history", async ({
		page,
	}) => {
		const timestamp = "2026-08-30T12:00:00Z";
		const collection = {
			id: 1,
			name: "Infrastructure",
			description: "",
			parent_collection_id: null,
			revision: 1,
			created_at: timestamp,
			updated_at: timestamp,
		};
		const classRequests: URL[] = [];

		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/classes?**",
			async (route) => {
				const requestUrl = new URL(route.request().url());
				classRequests.push(requestUrl);
				const cursor = requestUrl.searchParams.get("cursor");
				const pageNumber =
					cursor === "class-page-3" ? 3 : cursor === "class-page-2" ? 2 : 1;
				const nextCursor =
					pageNumber === 1
						? "class-page-2"
						: pageNumber === 2
							? "class-page-3"
							: null;

				await route.fulfill({
					status: 200,
					contentType: "application/json",
					headers: nextCursor ? { "X-Next-Cursor": nextCursor } : undefined,
					body: JSON.stringify([
						{
							id: pageNumber,
							name: `Class page ${pageNumber}`,
							description: "",
							collection,
							json_schema: {},
							validate_schema: false,
							revision: 1,
							created_at: timestamp,
							updated_at: timestamp,
						},
					]),
				});
			},
		);

		await page.goto("/classes?limit=not-a-number");
		await expect(
			page.getByRole("link", { name: "Class page 1", exact: true }),
		).toBeVisible();
		expect(classRequests.at(-1)?.searchParams.get("limit")).toBe("100");

		await page.getByRole("button", { name: "Next page" }).click();
		await expect(
			page.getByRole("link", { name: "Class page 2", exact: true }),
		).toBeVisible();
		await page.getByRole("button", { name: "Next page" }).click();
		await expect(
			page.getByRole("link", { name: "Class page 3", exact: true }),
		).toBeVisible();

		await page.goBack();
		await expect(
			page.getByRole("link", { name: "Class page 2", exact: true }),
		).toBeVisible();
		await page.goForward();
		await expect(
			page.getByRole("link", { name: "Class page 3", exact: true }),
		).toBeVisible();
		await page.goBack();
		await expect(
			page.getByRole("link", { name: "Class page 2", exact: true }),
		).toBeVisible();

		await page.getByRole("button", { name: "Previous page" }).click();
		await expect(
			page.getByRole("link", { name: "Class page 1", exact: true }),
		).toBeVisible();
		expect(new URL(page.url()).searchParams.has("cursor")).toBe(false);
	});

	test("group member pagination preserves selection across browser history", async ({
		page,
	}) => {
		const groupId = 92092;
		const timestamp = "2026-08-30T12:00:00Z";
		const memberRequests: URL[] = [];
		const buildMembership = (principalId: number) => ({
			created_at: timestamp,
			group_id: groupId,
			principal: {
				created_at: timestamp,
				identity_scope: "local",
				kind: "user",
				name: `member-${principalId}`,
				principal_id: principalId,
				revision: 1,
				updated_at: timestamp,
			},
			principal_id: principalId,
			revision: 1,
			updated_at: timestamp,
		});

		await page.route(
			`**/_hubuum-bff/hubuum/api/v1/iam/groups/${groupId}`,
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify({
						created_at: timestamp,
						description: "Pagination test group",
						groupname: "pagination-test",
						id: groupId,
						identity_scope: "local",
						managed_by: "local",
						revision: 1,
						updated_at: timestamp,
					}),
				});
			},
		);
		await page.route(
			`**/_hubuum-bff/hubuum/api/v1/iam/groups/${groupId}/members?**`,
			async (route) => {
				const requestUrl = new URL(route.request().url());
				memberRequests.push(requestUrl);
				const cursor = requestUrl.searchParams.get("cursor");
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					headers: {
						"X-Total-Count": "251",
						...(cursor === null
							? { "X-Next-Cursor": "membership-page-2" }
							: { "X-Prev-Cursor": "membership-page-1" }),
					},
					body: JSON.stringify(
						cursor === "membership-page-2"
							? [buildMembership(251)]
							: Array.from({ length: 250 }, (_, index) =>
									buildMembership(index + 1),
								),
					),
				});
			},
		);

		await page.goto(`/admin/groups/${groupId}?limit=250`);
		await expect(
			page.getByRole("heading", { name: "Members (251)", exact: true }),
		).toBeVisible();
		await expect(page.getByText("Showing 250 of 251")).toBeVisible();
		await page
			.getByRole("checkbox", { name: "Select member member-1", exact: true })
			.check();
		await expect(page.getByText("1 selected", { exact: true })).toBeVisible();

		await page.getByRole("button", { name: "Next page" }).click();
		await expect(page.getByText("Showing 1 of 251")).toBeVisible();
		await page
			.getByRole("checkbox", { name: "Select member member-251", exact: true })
			.check();
		await expect(page.getByText("2 selected", { exact: true })).toBeVisible();

		await page.goBack();
		await expect(
			page.getByRole("checkbox", {
				name: "Select member member-1",
				exact: true,
			}),
		).toBeChecked();
		await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
		await page.goForward();
		await expect(
			page.getByRole("checkbox", {
				name: "Select member member-251",
				exact: true,
			}),
		).toBeChecked();
		await expect(page.getByText("2 selected", { exact: true })).toBeVisible();

		expect(memberRequests.length).toBeGreaterThanOrEqual(2);
		expect(memberRequests[0]?.searchParams.get("limit")).toBe("250");
		expect(memberRequests[0]?.searchParams.has("sort")).toBe(false);
		expect(memberRequests[0]?.searchParams.get("include_total")).toBe("true");
		expect(memberRequests[1]?.searchParams.get("cursor")).toBe(
			"membership-page-2",
		);
	});

	test("export template targets resolve beyond the first resource page", async ({
		page,
	}) => {
		const templateId = 93093;
		const targetId = 251;
		const timestamp = "2026-08-30T12:00:00Z";
		const collectionRequests: URL[] = [];
		const classRequests: URL[] = [];
		const buildCollection = (id: number) => ({
			created_at: timestamp,
			description: "",
			id,
			name: `collection-${id}`,
			parent_collection_id: null,
			revision: 1,
			updated_at: timestamp,
		});
		const buildClass = (id: number) => ({
			collection: buildCollection(id),
			created_at: timestamp,
			description: "",
			id,
			json_schema: { type: "object" },
			name: `class-${id}`,
			revision: 1,
			updated_at: timestamp,
			validate_schema: true,
		});
		const template = {
			class_id: targetId,
			collection_id: targetId,
			content_type: "text/plain",
			created_at: timestamp,
			default_limits: null,
			default_missing_data_policy: "strict",
			default_query: null,
			description: "References resources on page two",
			id: templateId,
			include: null,
			kind: "export",
			name: "Late catalog template",
			relation_context: null,
			revision: 1,
			scope_kind: "objects_in_class",
			template: "{{ items | tojson }}",
			updated_at: timestamp,
		};

		await page.route("**/api/v1/export-templates**", async (route) => {
			const pathname = new URL(route.request().url()).pathname;
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(
					pathname.endsWith(`/api/v1/export-templates/${templateId}`)
						? template
						: [template],
				),
			});
		});
		await page.route("**/api/v1/collections?**", async (route) => {
			const requestUrl = new URL(route.request().url());
			collectionRequests.push(requestUrl);
			const cursor = requestUrl.searchParams.get("cursor");
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				headers:
					cursor === null
						? { "X-Next-Cursor": "collections-page-2" }
						: undefined,
				body: JSON.stringify(
					cursor === "collections-page-2"
						? [buildCollection(targetId)]
						: Array.from({ length: 250 }, (_, index) =>
								buildCollection(index + 1),
							),
				),
			});
		});
		await page.route("**/api/v1/classes?**", async (route) => {
			const requestUrl = new URL(route.request().url());
			classRequests.push(requestUrl);
			const cursor = requestUrl.searchParams.get("cursor");
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				headers:
					cursor === null ? { "X-Next-Cursor": "classes-page-2" } : undefined,
				body: JSON.stringify(
					cursor === "classes-page-2"
						? [buildClass(targetId)]
						: Array.from({ length: 250 }, (_, index) => buildClass(index + 1)),
				),
			});
		});
		await page.route(
			`**/_hubuum-bff/classes/${targetId}/objects?**`,
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: "[]",
				});
			},
		);
		await page.route(
			`**/api/v1/classes/${targetId}/related/classes?**`,
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: "[]",
				});
			},
		);

		await page.goto(`/exports/templates/${templateId}`);
		await expect(
			page.getByRole("heading", { name: template.name, exact: true }),
		).toBeVisible();
		await page.getByRole("tab", { name: /2\. Target/ }).click();

		const collectionSelect = page.getByLabel("Collection", { exact: true });
		const classSelect = page.getByLabel("Class", { exact: true });
		await expect(collectionSelect).toHaveValue(String(targetId));
		await expect(collectionSelect.locator("option:checked")).toContainText(
			`collection-${targetId}`,
		);
		await expect(classSelect).toHaveValue(String(targetId));
		await expect(classSelect.locator("option:checked")).toHaveText(
			`class-${targetId} (#${targetId})`,
		);
		expect(collectionRequests).toHaveLength(2);
		expect(classRequests).toHaveLength(2);
		expect(collectionRequests[0]?.searchParams.get("include_total")).toBe(
			"false",
		);
		expect(collectionRequests[1]?.searchParams.get("cursor")).toBe(
			"collections-page-2",
		);
		expect(classRequests[1]?.searchParams.get("cursor")).toBe("classes-page-2");
	});

	test("core resource selectors resolve IDs beyond the first 250", async ({
		page,
	}) => {
		const timestamp = "2026-08-30T12:00:00Z";
		const classRequests: URL[] = [];
		const collectionRequests: URL[] = [];
		const buildCollection = (id: number) => ({
			id,
			name: `collection-${id}`,
			description: "",
			parent_collection_id: null,
			revision: 1,
			created_at: timestamp,
			updated_at: timestamp,
		});
		const buildClass = (id: number) => ({
			id,
			name: id === 251 ? "Catalog entries" : `class-${id}`,
			description: "",
			collection: buildCollection(id === 251 ? 351 : id),
			json_schema: {},
			validate_schema: false,
			revision: 1,
			created_at: timestamp,
			updated_at: timestamp,
		});

		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/classes?**",
			async (route) => {
				const requestUrl = new URL(route.request().url());
				classRequests.push(requestUrl);
				const exactId = requestUrl.searchParams.get("id__in");
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					headers: exactId ? undefined : { "X-Next-Cursor": "class-page-2" },
					body: JSON.stringify(
						exactId === "251"
							? [buildClass(251)]
							: Array.from({ length: 250 }, (_, index) =>
									buildClass(index + 1),
								),
					),
				});
			},
		);
		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/collections?**",
			async (route) => {
				const requestUrl = new URL(route.request().url());
				collectionRequests.push(requestUrl);
				const exactId = requestUrl.searchParams.get("id__in");
				const nameSearch = requestUrl.searchParams.get("name__icontains");
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify(
						exactId === "351" || nameSearch === "collection-351"
							? [buildCollection(351)]
							: [],
					),
				});
			},
		);
		await page.route("**/_hubuum-bff/classes/251/objects?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: "[]",
			});
		});

		await page.goto("/objects?classId=251");
		await expect(page).toHaveURL(/\/objects\?classId=251$/);
		await expect(
			page.getByRole("button", {
				name: "Objects class context: Catalog entries",
			}),
		).toContainText("Catalog entries");
		const exactClassRequest = classRequests.find(
			(requestUrl) => requestUrl.searchParams.get("id__in") === "251",
		);
		expect(exactClassRequest?.searchParams.get("include_total")).toBe("false");
		expect(exactClassRequest?.searchParams.get("limit")).toBe("1");

		await page
			.locator(".objects-resource-index .resource-index-heading")
			.getByRole("button", { name: "New Catalog entry" })
			.click();
		const objectDialog = page.getByRole("dialog", {
			name: "Create Catalog entry",
		});
		await expect(
			objectDialog.getByLabel("Collection", { exact: true }),
		).toHaveValue("351");
		await expect(
			objectDialog.getByText("Selected: collection-351 (#351)"),
		).toBeVisible();
		expect(
			collectionRequests.some(
				(requestUrl) =>
					requestUrl.searchParams.get("id__in") === "351" &&
					requestUrl.searchParams.get("include_total") === "false",
			),
		).toBe(true);

		await page.goto("/classes?create=1");
		const classDialog = page.getByRole("dialog", { name: "Create class" });
		await classDialog.getByRole("button", { name: "Find collection" }).click();
		await classDialog
			.getByRole("combobox", { name: "Collection name or ID" })
			.fill("collection-351");
		await classDialog
			.getByRole("listbox", { name: "Find collection search results" })
			.getByRole("option", { name: /collection-351/ })
			.click();
		await expect(
			classDialog.getByLabel("Collection", { exact: true }),
		).toHaveValue("351");
		expect(
			collectionRequests.some(
				(requestUrl) =>
					requestUrl.searchParams.get("name__icontains") === "collection-351" &&
					requestUrl.searchParams.get("include_total") === "false",
			),
		).toBe(true);
	});

	test("Administration navigation groups identity and operations", async ({
		page,
	}) => {
		await page
			.getByRole("button", { name: "Administration", exact: true })
			.click();

		const iamTrigger = page.getByRole("button", {
			name: "IAM: manage users, groups, and service accounts",
		});
		await iamTrigger.click();
		const iamPullout = page.getByRole("region", { name: "IAM navigation" });
		await expect(
			iamPullout.getByRole("link", { name: /Users:/ }),
		).toBeVisible();
		await expect(
			iamPullout.getByRole("link", { name: /Groups:/ }),
		).toBeVisible();
		await expect(
			iamPullout.getByRole("link", { name: /Service accounts:/ }),
		).toBeVisible();

		await expect(
			page.getByRole("button", {
				name: "Operations: manage remote targets and event delivery",
			}),
		).toBeVisible();
		await expect(
			page.getByRole("button", {
				name: "System: inspect configuration and manage backups",
			}),
		).toBeVisible();
	});

	test("events and search keep titles and actions in context", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 900 });
		await page.goto("/admin/events");

		await expect(page.locator(".topbar-heading")).toHaveCount(0);
		await expect(
			page.locator("#main-content .eyebrow", { hasText: "Admin" }),
		).toHaveCount(0);
		await expect(
			page.locator("#main-content").getByRole("heading", {
				name: "Events",
				exact: true,
			}),
		).toBeVisible();

		await page.route(`**${bffPrefix}/api/v1/search?*`, (route) =>
			route.fulfill({
				json: {
					query: "nommo",
					results: {
						collections: [
							{
								id: 1,
								name: "nommo",
								description: "Search fixture",
								parent_collection_id: null,
								created_at: "2026-01-01T12:00:00Z",
								updated_at: "2026-01-01T12:00:00Z",
								revision: 1,
							},
						],
						classes: [],
						objects: [],
					},
					next: {},
				},
			}),
		);
		await page.goto("/search?q=nommo");
		await expect(
			page.getByRole("heading", { name: "Search", exact: true }),
		).toHaveCount(0);
		await expect(
			page.getByRole("heading", { name: 'Results for "nommo"', exact: true }),
		).toBeVisible();
		await page.getByRole("button", { name: /Search anything/ }).click();
		await expect(
			page.getByRole("textbox", {
				name: "Find a resource, destination or action",
			}),
		).toHaveValue("nommo");
		await page.keyboard.press("Escape");
		await expect(page.getByText("Search", { exact: true })).toHaveCount(0);
		for (const [label, count] of [
			["Collections", 1],
			["Classes", 0],
			["Objects", 0],
		] as const) {
			const section = page
				.locator("section")
				.filter({
					has: page.getByRole("heading", {
						name: `${label}: ${count}`,
						exact: true,
					}),
				})
				.last();
			await expect(section).toBeVisible();
			await expect(section.getByRole("table")).toHaveCount(count);
			await expect(
				section.getByRole("button", { name: "Download", exact: true }),
			).toHaveCount(count);
		}
		await expect(
			page.getByRole("button", { name: "Download", exact: true }),
		).toBeEnabled();

		await page.goto("/search");
		await expect(
			page.getByRole("heading", { name: "Unified search" }),
		).toBeVisible();
		await expect(page.getByText("Search", { exact: true })).toHaveCount(0);
	});

	test("topology dropdowns share left-edge anchoring", async ({ page }) => {
		for (const label of ["Administration", "Observe"]) {
			const trigger = page.getByRole("button", { name: label, exact: true });
			await trigger.click();
			const menu = trigger.locator("..").locator(".topology-nav-menu-items");
			await expect(menu).toBeVisible();
			await expect
				.poll(() => menu.evaluate((element) => getComputedStyle(element).left))
				.toBe("0px");
			await trigger.click();
		}
	});

	test("workspace atmosphere survives an immediate page refresh", async ({
		page,
	}) => {
		await page.goto("/account/appearance");
		await expect(page.locator(".topbar-heading")).toHaveCount(0);
		await expect(
			page.locator("#main-content .eyebrow", { hasText: "Account" }),
		).toHaveCount(0);
		const atmosphere = page.getByRole("group", { name: "Atmosphere" });
		const selectedLabel =
			(
				await atmosphere
					.locator('button[aria-pressed="true"] strong')
					.textContent()
			)?.trim() ?? "Sunset";
		const target =
			selectedLabel === "Forest"
				? { accent: "amber", label: "Golden Hour", value: "golden-hour" }
				: { accent: "pine", label: "Forest", value: "forest" };
		const original =
			selectedLabel === "Golden Hour"
				? { accent: "amber", label: "Golden Hour", value: "golden-hour" }
				: selectedLabel === "Clouds"
					? { accent: "blue", label: "Clouds", value: "clouds" }
					: selectedLabel === "Forest"
						? { accent: "pine", label: "Forest", value: "forest" }
						: { accent: "rose", label: "Sunset", value: "sunset" };

		try {
			await atmosphere.getByRole("button", { name: target.label }).click();
			await expect(page.locator("html")).toHaveAttribute(
				"data-atmosphere",
				target.value,
			);
			await expect(page.locator("html")).toHaveAttribute(
				"data-accent",
				target.accent,
			);
			await expect(page.locator("html")).toHaveAttribute(
				"data-secondary-accent",
				target.accent,
			);

			await page.reload();

			await expect(page.locator("html")).toHaveAttribute(
				"data-atmosphere",
				target.value,
			);
			await expect(
				page
					.getByRole("group", { name: "Atmosphere" })
					.getByRole("button", { name: target.label }),
			).toHaveAttribute("aria-pressed", "true");
		} finally {
			await page.goto("/account/appearance");
			await page
				.getByRole("group", { name: "Atmosphere" })
				.getByRole("button", { name: original.label })
				.click();
			await expect(page.locator("html")).toHaveAttribute(
				"data-atmosphere",
				original.value,
			);
			await page.waitForTimeout(300);
		}
	});

	test("mobile resource pages expose one primary create action", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto("/collections");
		await expect(page.locator(".topbar .create-button")).toBeHidden();
		await expect(
			page.locator(".resource-index .resource-index-create"),
		).toBeHidden();
		await expect(page.locator(".fab--create")).toBeVisible();
	});

	test("resource filter actions stay inside their cards", async ({ page }) => {
		const resources = [
			{
				path: "/classes",
				action: "Find classes on this page",
			},
			{
				path: "/objects?classId=1",
				action: "Find objects on this page",
			},
		] as const;

		for (const width of [1440, 1100, 901, 768, 390]) {
			await page.setViewportSize({ width, height: 900 });

			for (const resource of resources) {
				await page.goto(resource.path);
				const card = page.locator(".resource-index").first();
				const action = page.getByRole("button", {
					name: resource.action,
				});
				await expect(card).toBeVisible();
				await expect(
					card.getByRole("button", { name: "Tools", exact: true }),
				).toHaveCount(0);
				await expect(
					card.getByRole("combobox", { name: /search scope/i }),
				).toHaveCount(0);
				await expect(action).toBeVisible();

				// Read both rectangles together: hydration can replace the card
				// between separate element-handle measurements.
				await expect
					.poll(
						() =>
							action.evaluate((element) => {
								const card = element.closest(".resource-index");
								if (!card || !element.isConnected) return false;
								const cardBounds = card.getBoundingClientRect();
								const actionBounds = element.getBoundingClientRect();
								return (
									cardBounds.width > 0 &&
									actionBounds.width > 0 &&
									actionBounds.left >= cardBounds.left - 1 &&
									actionBounds.right <= cardBounds.right + 1
								);
							}),
						{ message: `${resource.action} fits its card at ${width}px` },
					)
					.toBe(true);
			}
		}
	});

	test("object relation creation searches target objects inline on demand", async ({
		page,
	}) => {
		const timestamp = "2026-08-18T12:00:00Z";
		const collection = {
			id: 1,
			name: "Infrastructure",
			description: "",
			parent_collection_id: null,
			revision: 1,
			created_at: timestamp,
			updated_at: timestamp,
		};
		const classes = [
			{
				id: 1,
				name: "Hosts",
				description: "",
				collection,
				json_schema: {},
				validate_schema: false,
				revision: 1,
				created_at: timestamp,
				updated_at: timestamp,
			},
			{
				id: 2,
				name: "Switches",
				description: "",
				collection,
				json_schema: {},
				validate_schema: false,
				revision: 1,
				created_at: timestamp,
				updated_at: timestamp,
			},
		];
		const sourceObject = {
			id: 35,
			name: "adlet.uio.no",
			description: "",
			collection_id: collection.id,
			hubuum_class_id: classes[0].id,
			data: {},
			revision: 1,
			created_at: timestamp,
			updated_at: timestamp,
		};
		const targetObject = {
			...sourceObject,
			id: 72,
			name: "switch-core-01",
			hubuum_class_id: classes[1].id,
		};
		const classRelationRequests: URL[] = [];
		const targetObjectRequests: URL[] = [];

		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/classes?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify(classes),
				});
			},
		);
		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/collections?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify([collection]),
				});
			},
		);
		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/classes/1/related/relations?**",
			async (route) => {
				const requestUrl = new URL(route.request().url());
				classRelationRequests.push(requestUrl);
				const cursor = requestUrl.searchParams.get("cursor");
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					headers:
						cursor === null
							? { "X-Next-Cursor": "relation-page-2" }
							: undefined,
					body: JSON.stringify(
						cursor === "relation-page-2"
							? [
									{
										id: 9,
										from_hubuum_class_id: 1,
										to_hubuum_class_id: 2,
										from_max_relations: null,
										to_max_relations: null,
										forward_template_alias: null,
										reverse_template_alias: null,
										revision: 1,
										created_at: timestamp,
										updated_at: timestamp,
									},
								]
							: [],
					),
				});
			},
		);
		await page.route("**/_hubuum-bff/classes/1/objects?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([sourceObject]),
			});
		});
		await page.route("**/_hubuum-bff/classes/2/objects**", async (route) => {
			targetObjectRequests.push(new URL(route.request().url()));
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([targetObject]),
			});
		});
		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/classes/1/objects/35/related/objects?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: "[]",
				});
			},
		);

		await page.goto("/relations/objects?classId=1&objectId=35&create=1");
		const dialog = page.getByRole("dialog", {
			name: "Create object relation",
		});
		await expect(dialog).toBeVisible();
		await expect(dialog.getByLabel("Connected class")).toHaveValue("2");
		expect(classRelationRequests).toHaveLength(2);
		expect(classRelationRequests[0]?.searchParams.get("limit")).toBe("250");
		expect(classRelationRequests[0]?.searchParams.get("sort")).toBe("id.asc");
		expect(classRelationRequests[0]?.searchParams.get("include_total")).toBe(
			"false",
		);
		expect(classRelationRequests[0]?.searchParams.has("cursor")).toBe(false);
		expect(classRelationRequests[1]?.searchParams.get("cursor")).toBe(
			"relation-page-2",
		);
		await page.waitForTimeout(350);
		expect(targetObjectRequests).toHaveLength(0);

		await expect(
			dialog.getByRole("button", { name: "Find object" }),
		).toHaveCount(0);
		const objectLookup = dialog.getByRole("combobox", {
			name: "Connected object name or ID",
		});
		await objectLookup.fill("sw");
		await page.waitForTimeout(350);
		expect(targetObjectRequests).toHaveLength(0);

		const targetRequest = page.waitForRequest((request) =>
			new URL(request.url()).pathname.endsWith("/classes/2/objects"),
		);
		await objectLookup.fill("switch-core");
		const requestUrl = new URL((await targetRequest).url());
		expect(requestUrl.searchParams.get("name__icontains")).toBe("switch-core");
		expect(requestUrl.searchParams.get("limit")).toBe("50");
		expect(requestUrl.searchParams.get("include_total")).toBe("false");
		await dialog
			.getByRole("listbox", { name: "Find object search results" })
			.getByRole("option", { name: /switch-core-01/ })
			.click();
		await expect(objectLookup).toHaveValue("switch-core-01");
		await expect(
			dialog.getByRole("button", { name: "Create object relation" }),
		).toBeEnabled();
	});

	test("relation result views load beyond the first backend page", async ({
		page,
	}) => {
		const timestamp = "2026-08-30T12:00:00Z";
		const collection = {
			created_at: timestamp,
			description: "",
			id: 1,
			name: "Infrastructure",
			parent_collection_id: null,
			revision: 1,
			updated_at: timestamp,
		};
		const buildClass = (id: number, name: string) => ({
			collection,
			created_at: timestamp,
			description: "",
			id,
			json_schema: {},
			name,
			revision: 1,
			updated_at: timestamp,
			validate_schema: false,
		});
		const sourceClass = buildClass(1, "Hosts");
		const lateClass = buildClass(251, "Late connected class");
		const relatedClassRequests: URL[] = [];

		await page.route("**/api/v1/classes?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([sourceClass, lateClass]),
			});
		});
		await page.route("**/api/v1/collections?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([collection]),
			});
		});
		await page.route(
			"**/api/v1/classes/1/related/classes?**",
			async (route) => {
				const requestUrl = new URL(route.request().url());
				relatedClassRequests.push(requestUrl);
				const cursor = requestUrl.searchParams.get("cursor");
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					headers:
						cursor === null
							? { "X-Next-Cursor": "connected-class-page-2" }
							: undefined,
					body: JSON.stringify(
						cursor === "connected-class-page-2"
							? [
									{
										...lateClass,
										collection: undefined,
										collection_id: collection.id,
										path: [sourceClass.id, lateClass.id],
									},
								]
							: [],
					),
				});
			},
		);

		await page.goto("/relations/classes?classId=1&classView=connected");
		await expect(
			page.getByRole("row").filter({ hasText: lateClass.name }),
		).toBeVisible();
		expect(relatedClassRequests).toHaveLength(2);
		expect(relatedClassRequests[0]?.searchParams.get("limit")).toBe("250");
		expect(relatedClassRequests[0]?.searchParams.get("sort")).toBe(
			"path.asc,id.asc",
		);
		expect(relatedClassRequests[0]?.searchParams.get("include_total")).toBe(
			"false",
		);
		expect(relatedClassRequests[1]?.searchParams.get("cursor")).toBe(
			"connected-class-page-2",
		);
	});

	test("relations source objects preserve bookmarks and search on demand", async ({
		page,
	}) => {
		const timestamp = "2026-08-30T12:00:00Z";
		const collection = {
			created_at: timestamp,
			description: "",
			id: 1,
			name: "Infrastructure",
			parent_collection_id: null,
			revision: 1,
			updated_at: timestamp,
		};
		const sourceClass = {
			collection,
			created_at: timestamp,
			description: "",
			id: 1,
			json_schema: {},
			name: "Hosts",
			revision: 1,
			updated_at: timestamp,
			validate_schema: false,
		};
		const buildObject = (id: number, name: string) => ({
			collection_id: collection.id,
			created_at: timestamp,
			data: {},
			description: "",
			hubuum_class_id: sourceClass.id,
			id,
			name,
			revision: 1,
			updated_at: timestamp,
		});
		const bookmarkedObject = buildObject(351, "Bookmarked source object");
		const replacementObject = buildObject(352, "Replacement source object");
		const objectDirectoryRequests: URL[] = [];

		await page.route("**/api/v1/classes?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([sourceClass]),
			});
		});
		await page.route("**/api/v1/collections?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([collection]),
			});
		});
		await page.route(
			"**/api/v1/classes/1/related/relations?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: "[]",
				});
			},
		);
		await page.route("**/_hubuum-bff/classes/1/objects?**", async (route) => {
			const requestUrl = new URL(route.request().url());
			objectDirectoryRequests.push(requestUrl);
			const exactIds = requestUrl.searchParams.get("id__in");
			const nameSearch = requestUrl.searchParams.get("name__icontains");
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(
					exactIds === String(bookmarkedObject.id)
						? [bookmarkedObject]
						: exactIds === String(replacementObject.id) ||
								nameSearch === "Replacement source object"
							? [replacementObject]
							: [],
				),
			});
		});
		await page.route(
			"**/api/v1/classes/1/objects/*/related/objects?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: "[]",
				});
			},
		);

		await page.goto(
			`/relations/objects?classId=1&objectId=${bookmarkedObject.id}`,
		);
		await expect(
			page.getByText(bookmarkedObject.name, { exact: true }),
		).toBeVisible();
		await expect(page).toHaveURL(new RegExp(`objectId=${bookmarkedObject.id}`));
		const bookmarkedRequest = objectDirectoryRequests.find(
			(requestUrl) =>
				requestUrl.searchParams.get("id__in") === String(bookmarkedObject.id),
		);
		expect(bookmarkedRequest?.searchParams.get("limit")).toBe("50");
		expect(bookmarkedRequest?.searchParams.get("include_total")).toBe("false");

		await page.getByRole("button", { name: "Find object" }).click();
		await page
			.getByRole("combobox", {
				name: "Relations source object name or ID",
			})
			.fill(replacementObject.name);
		await page
			.getByRole("option", { name: new RegExp(replacementObject.name) })
			.click();
		await expect(page).toHaveURL(
			new RegExp(`objectId=${replacementObject.id}`),
		);
		await expect(
			page.getByText(replacementObject.name, { exact: true }),
		).toBeVisible();
		expect(
			objectDirectoryRequests.some(
				(requestUrl) =>
					requestUrl.searchParams.get("name__icontains") ===
					replacementObject.name,
			),
		).toBe(true);
		expect(
			objectDirectoryRequests.some(
				(requestUrl) =>
					requestUrl.searchParams.get("id__in") ===
					String(replacementObject.id),
			),
		).toBe(true);
	});

	test("table resizing preserves columns to the left", async ({ page }) => {
		const timestamp = "2026-07-29T12:00:00Z";
		const collection = {
			id: 1,
			name: "Root",
			description: "",
			parent_collection_id: null,
			created_at: timestamp,
			updated_at: timestamp,
		};
		await page.route("**/api/v1/classes?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				headers: {
					"X-Total-Count": "1",
				},
				body: JSON.stringify([
					{
						id: 1,
						name: "Machines",
						description: "Managed hosts",
						collection,
						json_schema: {},
						validate_schema: false,
						created_at: timestamp,
						updated_at: timestamp,
					},
				]),
			});
		});
		await page.route("**/api/v1/collections?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([collection]),
			});
		});
		await page.setViewportSize({ width: 1440, height: 900 });
		const toolsShareOneRow = (
			selector: string,
			inputLabel: string,
			searchLabel: string,
		) =>
			page.locator(selector).evaluate(
				(element, labels) => {
					const input = element.querySelector<HTMLElement>(
						`input[aria-label="${labels.input}"]`,
					);
					const search = element.querySelector<HTMLElement>(
						`button[aria-label="${labels.search}"]`,
					);
					const download = element.querySelector<HTMLElement>(
						".table-export-trigger",
					);
					if (!input || !search || !download) {
						return false;
					}
					const inputBounds = input.getBoundingClientRect();
					const searchBounds = search.getBoundingClientRect();
					const downloadBounds = download.getBoundingClientRect();
					const centerY = (bounds: DOMRect) => bounds.top + bounds.height / 2;
					return (
						getComputedStyle(element).display === "flex" &&
						downloadBounds.right <= inputBounds.left &&
						inputBounds.right <= searchBounds.left &&
						Math.abs(centerY(downloadBounds) - centerY(inputBounds)) <= 1 &&
						Math.abs(centerY(inputBounds) - centerY(searchBounds)) <= 1
					);
				},
				{ input: inputLabel, search: searchLabel },
			);

		await page.goto("/collections");
		const collectionTools = page.locator(".collections-table-tools");
		await expect(
			collectionTools.getByRole("button", { name: "Download" }),
		).toBeVisible();
		expect(
			await toolsShareOneRow(
				".collections-table-tools",
				"Find collections on this loaded page",
				"Find collections on this page",
			),
		).toBe(true);

		await page.evaluate(() =>
			window.localStorage.removeItem("hubuum.table.classes.widths"),
		);
		await page.goto("/classes");

		const tableTools = page.locator(".classes-table-tools");
		await expect(
			tableTools.getByRole("button", { name: "Download" }),
		).toBeVisible();
		expect(
			await toolsShareOneRow(
				".classes-table-tools",
				"Find classes on this loaded page",
				"Find classes on this page",
			),
		).toBe(true);

		const table = page.locator("#classes-table");
		const headers = table.locator("thead th");
		const headerRow = table.locator("thead tr");
		const selectAll = table.getByLabel("Select all classes");
		const resizeHandle = headers.nth(2).locator(".resize-handle");
		const lastResizeHandle = headers.last().locator(".resize-handle");
		await expect(headers).toHaveCount(5);
		await expect(resizeHandle).toBeVisible();
		await expect(lastResizeHandle).toBeVisible();
		const [headerRowBounds, selectAllBounds] = await Promise.all([
			headerRow.boundingBox(),
			selectAll.boundingBox(),
		]);
		expect(headerRowBounds).not.toBeNull();
		expect(selectAllBounds).not.toBeNull();
		expect(
			headerRowBounds?.height ?? Number.POSITIVE_INFINITY,
		).toBeLessThanOrEqual(36);
		expect(
			Math.abs(
				(headerRowBounds?.y ?? 0) +
					(headerRowBounds?.height ?? 0) / 2 -
					((selectAllBounds?.y ?? 0) + (selectAllBounds?.height ?? 0) / 2),
			),
		).toBeLessThanOrEqual(1);

		const readGeometry = () =>
			headers.evaluateAll((elements) =>
				elements.map((element) => {
					const bounds = element.getBoundingClientRect();
					return {
						left: Math.round(bounds.left),
						width: Math.round(bounds.width),
					};
				}),
			);
		const before = await readGeometry();
		const handleBounds = await resizeHandle.boundingBox();
		expect(handleBounds).not.toBeNull();

		const dragDistance = 64;
		const dragStartX = (handleBounds?.x ?? 0) + (handleBounds?.width ?? 0) / 2;
		const dragY = (handleBounds?.y ?? 0) + (handleBounds?.height ?? 0) / 2;
		await page.mouse.move(dragStartX, dragY);
		await page.mouse.down();
		await page.mouse.move(dragStartX + dragDistance, dragY, { steps: 4 });
		await page.mouse.up();

		const after = await readGeometry();
		expect(before[0]?.width).toBeLessThanOrEqual(36);
		expect(after[0]).toEqual(before[0]);
		expect(after[1]).toEqual(before[1]);
		expect(after[2]?.left).toBe(before[2]?.left);
		expect(after[2]?.width).toBe((before[2]?.width ?? 0) + dragDistance);
		expect(after[3]?.left).toBe((before[3]?.left ?? 0) + dragDistance);
		expect(after[3]?.width).toBe(before[3]?.width);
		expect(after[4]?.left).toBe((before[4]?.left ?? 0) + dragDistance);
		expect(after[4]?.width).toBe(before[4]?.width);

		await lastResizeHandle.scrollIntoViewIfNeeded();
		await expect(lastResizeHandle).toBeInViewport();
		const beforeLastResize = await readGeometry();
		const lastHandleBounds = await lastResizeHandle.boundingBox();
		expect(lastHandleBounds).not.toBeNull();
		const lastDragDistance = -48;
		const lastDragStartX =
			(lastHandleBounds?.x ?? 0) + (lastHandleBounds?.width ?? 0) / 2;
		const lastDragY =
			(lastHandleBounds?.y ?? 0) + (lastHandleBounds?.height ?? 0) / 2;
		await page.mouse.move(lastDragStartX, lastDragY);
		await page.mouse.down();
		await page.mouse.move(lastDragStartX + lastDragDistance, lastDragY, {
			steps: 3,
		});
		await page.mouse.up();

		const afterLastResize = await readGeometry();
		expect(afterLastResize.slice(0, 4).map(({ width }) => width)).toEqual(
			beforeLastResize.slice(0, 4).map(({ width }) => width),
		);
		const beforeTableLeft = beforeLastResize[0]?.left ?? 0;
		const afterTableLeft = afterLastResize[0]?.left ?? 0;
		expect(afterLastResize.map(({ left }) => left - afterTableLeft)).toEqual(
			beforeLastResize.map(({ left }) => left - beforeTableLeft),
		);
		expect(afterLastResize[4]?.width).toBe(
			(beforeLastResize[4]?.width ?? 0) + lastDragDistance,
		);
	});

	test("resource counts share the contextual heading with create", async ({
		page,
	}) => {
		const timestamp = "2026-07-29T12:00:00Z";
		let objectRequestCount = 0;
		await page.route("**/api/v1/classes?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([
					{
						id: 1,
						name: "Math",
						description: "",
						collection: {
							id: 1,
							name: "Root",
							description: "",
							parent_collection_id: null,
							created_at: timestamp,
							updated_at: timestamp,
						},
						json_schema: {},
						validate_schema: false,
						created_at: timestamp,
						updated_at: timestamp,
					},
				]),
			});
		});
		await page.route("**/_hubuum-bff/classes/1/objects?**", async (route) => {
			objectRequestCount += 1;
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				headers: {
					"X-Total-Count": "9",
				},
				body: JSON.stringify(
					["Euler", "Noether"].map((name, index) => ({
						id: index + 1,
						name,
						description: "",
						collection_id: 1,
						hubuum_class_id: 1,
						data: {},
						computed: {
							shared: {
								errors: {},
								materialization_stale: false,
								revision: 1,
								values: {},
							},
						},
						created_at: timestamp,
						updated_at: timestamp,
					})),
				),
			});
		});

		await page.goto("/objects?classId=1");

		const card = page.locator(".objects-resource-index");
		const heading = card.locator(".resource-index-heading");
		const summary = heading.locator(".resource-index-summary");
		const create = heading.getByRole("button", { name: "New Math" });
		await expect(
			heading.getByRole("heading", { name: "Objects" }),
		).toBeVisible();
		await expect(
			heading.getByRole("button", { name: "Objects class context" }),
		).toContainText("Math");
		await expect(summary).toContainText("2/9");
		await expect(create).toBeVisible();
		await expect(page.locator(".fab--create")).toBeHidden();
		await expect(page.locator(".topbar .topbar-left")).toHaveCount(0);
		await expect(
			page
				.locator(".topbar")
				.getByRole("button", { name: "Objects class context" }),
		).toHaveCount(0);

		const searchTools = card.locator(".object-export-search-tools");
		await expect(searchTools).toBeVisible();
		const bounds = await Promise.all(
			[
				searchTools.locator(".table-filter-input"),
				searchTools.getByRole("button", { name: "Find objects on this page" }),
			].map((control) => control.boundingBox()),
		);
		const [input, button] = bounds;
		if (!input || !button) throw new Error("Missing search controls");
		expect(input.x + input.width).toBeLessThanOrEqual(button.x);
		const centerY = (rect: { y: number; height: number }) =>
			rect.y + rect.height / 2;
		expect(Math.abs(centerY(input) - centerY(button))).toBeLessThanOrEqual(1);
		const view = card.getByRole("button", { name: "View ▾" });
		await view.click();
		await expect(
			card.getByRole("button", { name: "Download 2 visible rows" }),
		).toBeVisible();
		await view.click();

		const objectTable = page.locator("#objects-table");
		const selectHeader = objectTable.locator("thead th").first();
		const idHeader = objectTable.locator('thead th[data-column-key="id"]');
		const idResizeHandle = idHeader.locator(".resize-handle");
		const selectHeaderBounds = await selectHeader.boundingBox();
		const idResizeHandleBounds = await idResizeHandle.boundingBox();
		expect(
			selectHeaderBounds?.width ?? Number.POSITIVE_INFINITY,
		).toBeLessThanOrEqual(38);
		expect(idResizeHandleBounds).not.toBeNull();

		const requestCountBeforeResize = objectRequestCount;
		const sortBeforeResize = await idHeader.getAttribute("aria-sort");
		const resizeStartX =
			(idResizeHandleBounds?.x ?? 0) + (idResizeHandleBounds?.width ?? 0) / 2;
		const resizeY =
			(idResizeHandleBounds?.y ?? 0) + (idResizeHandleBounds?.height ?? 0) / 2;
		await page.mouse.move(resizeStartX, resizeY);
		await page.mouse.down();
		await page.mouse.move(resizeStartX + 40, resizeY, { steps: 3 });
		await page.mouse.up();
		await page.waitForTimeout(150);
		expect(await idHeader.getAttribute("aria-sort")).toBe(sortBeforeResize);
		expect(objectRequestCount).toBe(requestCountBeforeResize);

		expect(
			await heading.evaluate((element) => {
				const summaryElement = element.querySelector(".resource-index-summary");
				const createElement = element.querySelector(".create-button");
				return Boolean(
					summaryElement &&
						createElement &&
						summaryElement.compareDocumentPosition(createElement) &
							Node.DOCUMENT_POSITION_FOLLOWING,
				);
			}),
		).toBe(true);
	});

	test("Stillwater keeps navigation separate from object context", async ({
		page,
	}) => {
		const timestamp = "2026-07-29T12:00:00Z";
		await page.route("**/api/v1/classes?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([
					{
						id: 1,
						name: "Infrastructure machines with extended lifecycle metadata",
						description: "",
						collection: {
							id: 1,
							name: "Operations",
							description: "",
							parent_collection_id: null,
							created_at: timestamp,
							updated_at: timestamp,
						},
						json_schema: {},
						validate_schema: false,
						created_at: timestamp,
						updated_at: timestamp,
					},
				]),
			});
		});

		for (const width of [1440, 1100, 901]) {
			await page.setViewportSize({ width, height: 900 });
			await page.goto("/objects?classId=1");

			const topbar = page.locator(".topbar");
			const navigation = topbar.locator(".topology-navigation--topbar");
			const resourceCard = page.locator(".objects-resource-index");
			const classSelect = resourceCard.getByRole("button", {
				name: "Objects class context",
			});
			await expect(navigation).toBeVisible();
			await expect(page.locator(".sidebar.card")).toBeHidden();
			await expect(resourceCard).toBeVisible();
			await expect(classSelect).toBeVisible();
			await expect(topbar.locator(".topbar-left")).toHaveCount(0);
			await expect(
				topbar.getByRole("button", { name: "Objects class context" }),
			).toHaveCount(0);

			const layout = await page.evaluate(() => {
				const topbarElement = document.querySelector<HTMLElement>(".topbar");
				const navigationElement = document.querySelector<HTMLElement>(
					".topology-navigation--topbar",
				);
				const identityElement = document.querySelector<HTMLElement>(
					".topology-topbar-identity",
				);
				const resourceCardElement = document.querySelector<HTMLElement>(
					".objects-resource-index",
				);
				const selectElement = document.querySelector<HTMLElement>(
					'[aria-label^="Objects class context:"]',
				);
				const utilitiesElement =
					document.querySelector<HTMLElement>(".topbar-right");
				const topbarBounds = topbarElement?.getBoundingClientRect();
				const navigationBounds = navigationElement?.getBoundingClientRect();
				const identityBounds = identityElement?.getBoundingClientRect();
				const resourceCardBounds = resourceCardElement?.getBoundingClientRect();
				const selectBounds = selectElement?.getBoundingClientRect();
				const utilitiesBounds = utilitiesElement?.getBoundingClientRect();
				return {
					bodyWidth: document.body.scrollWidth,
					identityBottom: identityBounds?.bottom ?? -1,
					navigationLeft: navigationBounds?.left ?? -1,
					navigationRight: navigationBounds?.right ?? Number.POSITIVE_INFINITY,
					navigationTop: navigationBounds?.top ?? -1,
					resourceCardLeft: resourceCardBounds?.left ?? -1,
					resourceCardRight:
						resourceCardBounds?.right ?? Number.POSITIVE_INFINITY,
					selectLeft: selectBounds?.left ?? -1,
					selectRight: selectBounds?.right ?? Number.POSITIVE_INFINITY,
					topbarLeft: topbarBounds?.left ?? -1,
					topbarRight: topbarBounds?.right ?? Number.POSITIVE_INFINITY,
					utilitiesLeft: utilitiesBounds?.left ?? -1,
					utilitiesRight: utilitiesBounds?.right ?? Number.POSITIVE_INFINITY,
					viewportWidth: window.innerWidth,
				};
			});

			expect(layout.bodyWidth).toBeLessThanOrEqual(layout.viewportWidth);
			expect(layout.navigationLeft).toBeGreaterThanOrEqual(layout.topbarLeft);
			expect(layout.navigationRight).toBeLessThanOrEqual(layout.topbarRight);
			expect(layout.utilitiesRight).toBeLessThanOrEqual(layout.topbarRight);
			expect(layout.selectLeft).toBeGreaterThanOrEqual(layout.resourceCardLeft);
			expect(layout.selectRight).toBeLessThanOrEqual(layout.resourceCardRight);
			// Keep the primary navigation on the identity row on tablet and desktop.
			expect(layout.navigationTop).toBeLessThan(layout.identityBottom);
			expect(layout.navigationRight).toBeLessThanOrEqual(
				layout.utilitiesLeft + 1,
			);
		}

		const topNavigation = page.locator(".topology-navigation--topbar");
		const dataMenu = topNavigation.getByRole("button", { name: "Data" });
		const workflowsMenu = topNavigation.getByRole("button", {
			name: "Workflows",
		});
		await dataMenu.click();
		await expect(dataMenu).toHaveAttribute("aria-expanded", "true");
		await expect(
			page
				.locator(".topology-navigation--topbar")
				.getByRole("link", { name: /Classes:/ }),
		).toBeVisible();

		await workflowsMenu.click();
		await expect(dataMenu).toHaveAttribute("aria-expanded", "false");
		await expect(workflowsMenu).toHaveAttribute("aria-expanded", "true");

		await page.locator("#main-content").click({ position: { x: 2, y: 2 } });
		await expect(workflowsMenu).toHaveAttribute("aria-expanded", "false");

		await page.setViewportSize({ width: 768, height: 900 });
		await page.reload();
		await expect(
			page.locator(".topbar .topology-navigation--topbar"),
		).toBeHidden();
		const openNavigation = page.getByRole("button", {
			name: "Open navigation",
		});
		await openNavigation.click();
		await expect(page.locator(".sidebar.card")).toBeInViewport();
	});

	test("Stillwater atmosphere visibly tints navigation and ambient detail", async ({
		page,
	}) => {
		await page.goto("/account/appearance");
		const atmosphere = page.getByRole("group", { name: "Atmosphere" });
		const selectedLabel =
			(
				await atmosphere
					.locator('button[aria-pressed="true"] strong')
					.textContent()
			)?.trim() ?? "Sunset";
		const targetLabel = selectedLabel === "Clouds" ? "Golden Hour" : "Clouds";
		const targetAtmosphere =
			targetLabel === "Clouds" ? "clouds" : "golden-hour";

		const readAtmosphere = () =>
			page.evaluate(() => {
				const rootStyle = getComputedStyle(document.documentElement);
				const topbar = document.querySelector<HTMLElement>(".topbar");
				return {
					accent: rootStyle.getPropertyValue("--accent").trim(),
					background: rootStyle.getPropertyValue("--bg").trim(),
					haze: rootStyle.getPropertyValue("--stillwater-haze").trim(),
					ink: rootStyle.getPropertyValue("--ink").trim(),
					secondary: rootStyle.getPropertyValue("--secondary-accent").trim(),
					topbarBackground: topbar
						? getComputedStyle(topbar).backgroundImage
						: "",
				};
			});
		const before = await readAtmosphere();

		try {
			await atmosphere.getByRole("button", { name: targetLabel }).click();
			await expect(page.locator("html")).toHaveAttribute(
				"data-atmosphere",
				targetAtmosphere,
			);

			const after = await readAtmosphere();
			expect(after.accent).not.toBe(before.accent);
			expect(after.background).not.toBe(before.background);
			expect(after.ink).not.toBe(before.ink);
			expect(after.secondary).not.toBe(before.secondary);
			expect(after.haze).not.toBe(before.haze);
			expect(after.topbarBackground).not.toBe(before.topbarBackground);
		} finally {
			await atmosphere.getByRole("button", { name: selectedLabel }).click();
		}
	});

	test("imports starts with a gated file-first workflow", async ({ page }) => {
		await page.goto("/imports");

		const fileTab = page.getByRole("tab", { name: /1\. File/ });
		const destinationTab = page.getByRole("tab", { name: /2\. Destination/ });
		const policiesTab = page.getByRole("tab", { name: /3\. Policies/ });
		const reviewTab = page.getByRole("tab", { name: /4\. Review/ });

		await expect(fileTab).toHaveAttribute("aria-selected", "true");
		await expect(destinationTab).toBeDisabled();
		await expect(policiesTab).toBeDisabled();
		await expect(reviewTab).toBeDisabled();
		await expect(
			page.getByRole("button", { name: "Choose file" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Continue to destination" }),
		).toBeDisabled();
	});

	test("imports resolves large collection and group directories", async ({
		page,
	}) => {
		const timestamp = "2026-08-30T12:00:00Z";
		const collectionRequests: URL[] = [];
		const groupRequests: URL[] = [];
		const buildCollection = (id: number, name: string) => ({
			id,
			name,
			description: "",
			parent_collection_id: null,
			revision: 1,
			created_at: timestamp,
			updated_at: timestamp,
		});
		const buildGroup = (
			id: number,
			groupname: string,
			identityScope = "local",
		) => ({
			id,
			groupname,
			identity_scope: identityScope,
			description: "",
		});
		const lateGroup = buildGroup(251, "late-group", "directory");

		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/iam/groups?**",
			async (route) => {
				const requestUrl = new URL(route.request().url());
				groupRequests.push(requestUrl);
				const cursor = requestUrl.searchParams.get("cursor");
				const exactId = requestUrl.searchParams.get("id__in");
				const nameSearch = requestUrl.searchParams.get("name__icontains");
				const isCompleteLookup = requestUrl.searchParams.get("limit") === "250";
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					headers:
						isCompleteLookup && !cursor && !exactId
							? { "X-Next-Cursor": "group-page-2" }
							: undefined,
					body: JSON.stringify(
						exactId === "251" || nameSearch
							? [lateGroup]
							: cursor === "group-page-2"
								? [lateGroup]
								: Array.from({ length: 250 }, (_, index) =>
										buildGroup(index + 1, `group-${index + 1}`),
									),
					),
				});
			},
		);
		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/collections?**",
			async (route) => {
				const requestUrl = new URL(route.request().url());
				collectionRequests.push(requestUrl);
				const cursor = requestUrl.searchParams.get("cursor");
				const nameSearch = requestUrl.searchParams.get("name__icontains") ?? "";
				const isExactLookup = requestUrl.searchParams.get("limit") === "250";
				const normalizedSearch = nameSearch.toLocaleLowerCase();
				let collections = [];
				if (normalizedSearch === "unique") {
					collections = [buildCollection(252, "Unique")];
				} else if (isExactLookup && cursor === "collection-page-2") {
					collections = [buildCollection(251, "Shared")];
				} else if (isExactLookup) {
					collections = Array.from({ length: 250 }, (_, index) =>
						buildCollection(
							index + 1,
							index === 249 ? "Shared" : `Collection ${index + 1}`,
						),
					);
				} else {
					collections = [
						buildCollection(250, "Shared"),
						buildCollection(251, "Shared"),
					];
				}
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					headers:
						isExactLookup && !cursor && normalizedSearch === "shared"
							? { "X-Next-Cursor": "collection-page-2" }
							: undefined,
					body: JSON.stringify(collections),
				});
			},
		);

		const importsReady = page.waitForResponse((response) => {
			const url = new URL(response.url());
			return (
				response.request().method() === "GET" &&
				url.pathname === `${bffPrefix}/api/v1/tasks` &&
				url.searchParams.get("kind") === "import"
			);
		});
		await page.goto("/imports");
		await importsReady;
		await expect(page.getByText("Loading previous imports...")).toBeHidden();

		await page.locator('input[type="file"]').setInputFiles({
			name: "large-directory-import.json",
			mimeType: "application/json",
			buffer: Buffer.from(
				JSON.stringify({
					version: 1,
					graph: {
						collections: [
							{ name: "Shared", description: "Import destination" },
						],
						collection_permissions: [
							{
								collection_key: { name: "Shared" },
								group_key: {
									groupname: "late-group",
									identity_scope: "directory",
								},
								permissions: ["read"],
							},
						],
					},
				}),
			),
		});
		const continueToDestination = page.getByRole("button", {
			name: "Continue to destination",
		});
		await expect(continueToDestination).toBeEnabled();
		await continueToDestination.click();

		await expect(
			page.getByText("File groups verified: directory/late-group"),
		).toBeVisible();
		await page.getByRole("button", { name: "Find group" }).click();
		await page.getByLabel("Group name or ID").fill("late-group");
		await page
			.getByRole("option", { name: /directory\/late-group.*#251/ })
			.click();
		await expect(
			page.getByText("Selected: directory/late-group (#251)"),
		).toBeVisible();

		await page
			.getByRole("spinbutton", { name: "Delegate group override" })
			.fill("");
		await page.getByRole("combobox").selectOption("existing_override");
		await expect(
			page.getByText(/Multiple visible collections are named Shared/),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Continue to policies" }),
		).toBeDisabled();

		await page.getByRole("button", { name: "Find collection" }).click();
		await page.getByLabel("Collection name or ID").fill("Unique");
		await page.getByRole("option", { name: /Unique.*#252/ }).click();
		await expect(page.getByText("Selected: Unique (#252)")).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Continue to policies" }),
		).toBeEnabled();

		expect(
			groupRequests.some(
				(requestUrl) =>
					requestUrl.searchParams.get("cursor") === "group-page-2" &&
					requestUrl.searchParams.get("include_total") === "false",
			),
		).toBe(true);
		expect(
			collectionRequests.some(
				(requestUrl) =>
					requestUrl.searchParams.get("cursor") === "collection-page-2" &&
					requestUrl.searchParams.get("include_total") === "false",
			),
		).toBe(true);
	});

	test("token expiry shows the effective server default lifetime", async ({
		page,
	}) => {
		await page.route("**/_hubuum-bff/hubuum/api/v1/config", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({
					authentication: {
						default_token_lifetime_hours: 36,
					},
					pagination: {
						default_page_limit: 50,
						max_page_limit: 250,
					},
				}),
			});
		});
		await page.goto("/account/tokens");
		await page.getByRole("button", { name: "Create new" }).click();

		await expect(
			page.getByText(
				"Leave blank to use the server default lifetime of 36 hours.",
				{ exact: true },
			),
		).toBeVisible();
	});

	test("token details can clone exact scopes with a fresh expiry", async ({
		page,
	}) => {
		await page.route(
			"**/_hubuum-bff/hubuum/api/v1/iam/me/tokens?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify([
						{
							id: 901,
							principal_id: 1,
							name: "expiring-token",
							description: "Deployment credential",
							issued: "2026-07-01T12:00:00Z",
							expires_at: "2026-07-02T12:00:00Z",
							scope: {
								permissions: ["ReadObject"],
								resources: null,
							},
						},
					]),
				});
			},
		);
		await page.goto("/account/tokens");
		await page
			.getByRole("row", { name: /View details for token 901 expiring-token/ })
			.click();

		const details = page.getByRole("dialog", { name: "Token #901" });
		await expect(details.getByText("Expired", { exact: true })).toBeVisible();
		await details.getByRole("button", { name: "Clone token" }).click();

		const clone = page.getByRole("dialog", { name: "Clone token #901" });
		await expect(
			clone.getByText(
				"Permission and resource scopes were copied from token #901. Its expiry was not copied, so this token will receive a fresh lifetime.",
			),
		).toBeVisible();
		await expect(clone.getByLabel("Name (optional)")).toHaveValue(
			"expiring-token (clone)",
		);
		await expect(clone.getByLabel("Expires (optional)")).toHaveValue("");

		await clone.getByRole("tab", { name: /Permission scope/ }).click();
		await expect(
			clone.getByRole("button", { name: /Custom permissions/ }),
		).toHaveAttribute("aria-pressed", "true");
		await expect(
			clone.getByRole("checkbox", { name: "ReadObject", exact: true }),
		).toBeChecked();
		await expect(
			clone.getByRole("checkbox", { name: "UpdateObject", exact: true }),
		).not.toBeChecked();
	});

	test("exports separates running, templates, and history into task views", async ({
		page,
	}) => {
		await page.route("**/api/v1/export-templates**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: "[]",
			});
		});
		await page.goto("/exports");

		const runTab = page.getByRole("tab", { name: /Reports/ });
		const oneOffTab = page.getByRole("tab", { name: /One-off/ });
		const templatesTab = page.getByRole("tab", { name: /Templates/ });
		const historyTab = page.getByRole("tab", { name: /History/ });

		await expect(runTab).toHaveAttribute("aria-selected", "true");
		await expect(
			page.getByRole("heading", { name: "Saved reports" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: /(?:New|Create).*template/i }),
		).toHaveCount(0);

		await oneOffTab.click();
		await expect(oneOffTab).toHaveAttribute("aria-selected", "true");
		await expect(
			page.getByRole("heading", { name: "One-off JSON export" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Run export" }),
		).toBeVisible();

		await templatesTab.click();
		const createTemplate = page.getByRole("button", {
			name: "Create new template",
		});
		await createTemplate.click();
		await expect(page).toHaveURL(/\/exports\/templates\/new$/);
		await expect(
			page.getByRole("heading", { name: "Create export template" }),
		).toBeVisible();
		const detailsTab = page.getByRole("tab", { name: /1\. Details/ });
		const targetTab = page.getByRole("tab", { name: /2\. Target/ });
		const filtersTab = page.getByRole("tab", { name: /3\. Query/ });
		const relatedTab = page.getByRole("tab", { name: /4\. Related/ });
		const rulesTab = page.getByRole("tab", { name: /5\. Rules/ });
		const appearanceTab = page.getByRole("tab", { name: /6\. Design/ });
		const templateHistoryTab = page.getByRole("tab", { name: /History/ });
		await expect(detailsTab).toHaveAttribute("aria-selected", "true");
		await expect(
			page.getByRole("heading", { name: "Template details" }),
		).toBeVisible();
		await expect(targetTab).toBeDisabled();
		await expect(appearanceTab).toBeDisabled();
		await expect(templateHistoryTab).toBeDisabled();
		await page
			.getByRole("textbox", { name: "Name", exact: true })
			.fill("Weekly inventory");
		await page
			.getByLabel("Description")
			.fill("The current inventory for operations.");
		await page
			.getByRole("button", { name: "Continue to target" })
			.first()
			.click();
		await expect(targetTab).toHaveAttribute("aria-selected", "true");
		await page
			.getByRole("combobox", { name: "Scope", exact: true })
			.selectOption("collections");
		await expect(appearanceTab).toBeEnabled();
		await page
			.getByRole("button", { name: "Continue to query" })
			.first()
			.click();
		await expect(filtersTab).toHaveAttribute("aria-selected", "true");
		await page.getByRole("button", { name: "Add filter" }).click();
		await expect(page.getByText("Filter 1", { exact: true })).toBeVisible();
		await page
			.getByRole("button", { name: "Continue to related" })
			.first()
			.click();
		await expect(relatedTab).toHaveAttribute("aria-selected", "true");
		await page
			.getByRole("button", { name: "Continue to rules" })
			.first()
			.click();
		await expect(rulesTab).toHaveAttribute("aria-selected", "true");
		await page
			.getByRole("button", { name: "Continue to design" })
			.first()
			.click();
		await expect(appearanceTab).toHaveAttribute("aria-selected", "true");
		await expect(
			page.getByRole("heading", { name: "Test output" }),
		).toBeVisible();
		let discardPrompt = "";
		page.once("dialog", async (dialog) => {
			discardPrompt = dialog.message();
			await dialog.accept();
		});
		await page.getByRole("button", { name: "Back to templates" }).click();
		expect(discardPrompt).toBe("Discard the changes to this export template?");
		await expect(page).toHaveURL(/\/exports\?view=templates$/);
		await expect(templatesTab).toHaveAttribute("aria-selected", "true");
		await expect(
			page.getByRole("heading", { name: "Template library" }),
		).toBeVisible();
		await expect(
			page.getByRole("button", { name: "Create new template" }),
		).toBeVisible();

		await historyTab.click();
		await expect(historyTab).toHaveAttribute("aria-selected", "true");
		await expect(
			page.getByRole("heading", { name: "Recent export runs" }),
		).toBeVisible();
	});

	test("directory popovers find group members and class-scoped export objects", async ({
		page,
	}) => {
		const suffix = globalThis.crypto.randomUUID();
		const collectionName = `e2e_directory_collection_${suffix}`;
		const className = `e2e_directory_class_${suffix}`;
		const objectName = `e2e_directory_object_${suffix}`;
		const serviceAccountName = `e2e_directory_actor_${suffix}`;
		const templateName = `e2e_directory_template_${suffix}`;
		const origin = new URL(page.url()).origin;
		let collectionId: number | null = null;
		let classId: number | null = null;
		let objectId: number | null = null;
		let serviceAccountId: number | null = null;
		let serviceAccountEtag: string | undefined;
		let templateId: number | null = null;

		try {
			const groupsResponse = await page.request.get(
				`${bffPrefix}/api/v1/iam/groups?limit=1&include_total=false`,
			);
			expect(groupsResponse.ok()).toBe(true);
			const groups = (await groupsResponse.json()) as Array<{ id: number }>;
			expect(groups.length).toBeGreaterThan(0);
			const groupId = groups[0].id;

			const collectionResponse = await page.request.post(
				`${bffPrefix}/api/v1/collections`,
				{
					data: {
						description: "Playwright directory-popover coverage",
						group_id: groupId,
						name: collectionName,
					},
					headers: { Origin: origin },
				},
			);
			expect(collectionResponse.status()).toBe(201);
			collectionId = ((await collectionResponse.json()) as { id: number }).id;

			const classResponse = await page.request.post(
				`${bffPrefix}/api/v1/classes`,
				{
					data: {
						collection_id: collectionId,
						description: "Playwright directory class",
						json_schema: { type: "object" },
						name: className,
						validate_schema: false,
					},
					headers: { Origin: origin },
				},
			);
			expect(classResponse.status()).toBe(201);
			classId = ((await classResponse.json()) as { id: number }).id;

			const objectResponse = await page.request.post(
				`/_hubuum-bff/classes/${classId}/objects`,
				{
					data: {
						collection_id: collectionId,
						data: { environment: "e2e" },
						description: "Playwright directory object",
						hubuum_class_id: classId,
						name: objectName,
					},
					headers: { Origin: origin },
				},
			);
			expect(objectResponse.status()).toBe(201);
			objectId = ((await objectResponse.json()) as { id: number }).id;

			const serviceAccountResponse = await page.request.post(
				`${bffPrefix}/api/v1/iam/service-accounts`,
				{
					data: {
						description: "Playwright directory principal",
						name: serviceAccountName,
						owner_group_id: groupId,
					},
					headers: { Origin: origin },
				},
			);
			expect(serviceAccountResponse.status()).toBe(201);
			serviceAccountId = (
				(await serviceAccountResponse.json()) as { id: number }
			).id;
			serviceAccountEtag = serviceAccountResponse.headers().etag;

			const templateResponse = await page.request.post(
				`${bffPrefix}/api/v1/export-templates`,
				{
					data: {
						class_id: classId,
						collection_id: collectionId,
						content_type: "text/plain",
						description: "Playwright directory report",
						kind: "export",
						name: templateName,
						scope_kind: "related_objects",
						template: "{{ source.name }}",
					},
					headers: { Origin: origin },
				},
			);
			expect(templateResponse.status()).toBe(201);
			templateId = ((await templateResponse.json()) as { id: number }).id;

			await page.goto(`/admin/groups/${groupId}`);
			const membersCard = page.locator("section.card").filter({
				has: page.getByRole("heading", { name: /Members/ }),
			});
			const membersHeight = await membersCard.evaluate(
				(element) => element.getBoundingClientRect().height,
			);
			await page.getByRole("button", { name: "Find member" }).click();
			const memberLookup = page
				.locator(`#admin-group-${groupId}-member-popover`)
				.getByRole("combobox", { name: "Name or principal ID" });
			await expect(memberLookup).toBeFocused();
			const principalRequest = page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					url.pathname.endsWith("/api/v1/iam/service-accounts") &&
					url.searchParams.get("name__icontains") === serviceAccountName &&
					url.searchParams.get("include_total") === "false"
				);
			});
			await memberLookup.fill(serviceAccountName);
			await principalRequest;
			const memberResults = page.getByRole("listbox", {
				name: "Find member search results",
			});
			await expect(memberResults).toBeVisible();
			expect(
				await membersCard.evaluate(
					(element) => element.getBoundingClientRect().height,
				),
			).toBeCloseTo(membersHeight, 1);
			await memberResults
				.getByRole("option")
				.filter({ hasText: serviceAccountName })
				.click();
			await expect(page.getByLabel("Add member")).toHaveValue(
				new RegExp(serviceAccountName),
			);
			await expect(
				page.getByRole("button", { name: "Add member" }),
			).toBeEnabled();

			await page.goto("/exports?view=one-off");
			// The template was created above; its loaded count confirms the
			// client has hydrated before changing the server-rendered select.
			await expect(
				page.getByRole("tab", { name: /Templates [1-9]\d* saved/ }),
			).toBeVisible();
			await page
				.getByRole("combobox", { name: "Scope", exact: true })
				.selectOption("related_objects");
			const oneOffForm = page.locator("form").filter({
				has: page.getByRole("button", { name: "Run export" }),
			});
			const oneOffHeight = await oneOffForm.evaluate(
				(element) => element.getBoundingClientRect().height,
			);
			await page.getByRole("button", { name: "Find class" }).click();
			const classLookup = page
				.locator("#one-off-export-class-popover")
				.getByRole("combobox", { name: "Class name" });
			const classRequest = page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					url.pathname.endsWith("/api/v1/classes") &&
					url.searchParams.get("name__icontains") === className &&
					url.searchParams.get("include_total") === "false"
				);
			});
			await classLookup.fill(className);
			await classRequest;
			const classResults = page.getByRole("listbox", {
				name: "Find class search results",
			});
			await expect(classResults).toBeVisible();
			expect(
				await oneOffForm.evaluate(
					(element) => element.getBoundingClientRect().height,
				),
			).toBeCloseTo(oneOffHeight, 1);
			await classResults
				.getByRole("option")
				.filter({ hasText: className })
				.click();
			await expect(
				page.getByRole("spinbutton", { name: "Class ID" }),
			).toHaveValue(String(classId));

			await page.getByRole("button", { name: "Find object" }).click();
			const objectLookup = page
				.locator("#one-off-export-object-popover")
				.getByRole("combobox", { name: "Object name or ID" });
			const objectRequest = page.waitForRequest((request) => {
				const url = new URL(request.url());
				return (
					url.pathname.endsWith(`/classes/${classId}/objects`) &&
					url.searchParams.get("name__icontains") === objectName &&
					url.searchParams.get("include_total") === "false"
				);
			});
			await objectLookup.fill(objectName);
			await objectRequest;
			const objectResults = page.getByRole("listbox", {
				name: "Find object search results",
			});
			await expect(objectResults).toBeVisible();
			const accessibility = await new AxeBuilder({ page })
				.include("form")
				.analyze();
			expect(
				accessibility.violations.filter((violation) =>
					["serious", "critical"].includes(violation.impact ?? ""),
				),
			).toEqual([]);
			await objectResults
				.getByRole("option")
				.filter({ hasText: objectName })
				.click();
			await expect(
				page.getByRole("spinbutton", { name: "Object ID" }),
			).toHaveValue(String(objectId));

			await page.goto(`/exports/reports/${templateId}`);
			await page.getByRole("button", { name: "Find object" }).click();
			const reportLookup = page
				.locator("#report-root-object-popover")
				.getByRole("combobox", { name: "Object name or ID" });
			await reportLookup.fill(objectName);
			await page
				.getByRole("listbox", { name: "Find object search results" })
				.getByRole("option")
				.filter({ hasText: objectName })
				.click();
			await expect(
				page.getByRole("spinbutton", { name: "Root object ID" }),
			).toHaveValue(String(objectId));

			await page.goto(`/exports/templates/${templateId}`);
			await page.getByRole("tab", { name: /6\. Design/ }).click();
			await page.getByRole("button", { name: "Find object" }).click();
			const testLookup = page
				.locator("#export-template-test-object-popover")
				.getByRole("combobox", { name: "Object name or ID" });
			await testLookup.fill(objectName);
			await page
				.getByRole("listbox", { name: "Find object search results" })
				.getByRole("option")
				.filter({ hasText: objectName })
				.click();
			await expect(
				page.getByRole("spinbutton", { name: "Test object ID" }),
			).toHaveValue(String(objectId));
		} finally {
			if (templateId !== null) {
				await page.request.delete(
					`${bffPrefix}/api/v1/export-templates/${templateId}`,
					{ headers: { Origin: origin } },
				);
			}
			if (serviceAccountId !== null) {
				await page.request.delete(
					`${bffPrefix}/api/v1/iam/service-accounts/${serviceAccountId}`,
					{
						headers: {
							Origin: origin,
							...(serviceAccountEtag ? { "If-Match": serviceAccountEtag } : {}),
						},
					},
				);
			}
			if (objectId !== null && classId !== null) {
				await page.request.delete(
					`${bffPrefix}/api/v1/classes/${classId}/${objectId}`,
					{ headers: { Origin: origin } },
				);
			}
			if (classId !== null) {
				await page.request.delete(`${bffPrefix}/api/v1/classes/${classId}`, {
					headers: { Origin: origin },
				});
			}
			if (collectionId !== null) {
				await page.request.delete(
					`${bffPrefix}/api/v1/collections/${collectionId}`,
					{ headers: { Origin: origin } },
				);
			}
		}
	});

	test("exposes raw task and bookmarkable template report links", async ({
		context,
		page,
	}) => {
		const timestamp = "2026-07-26T08:00:00Z";
		let template = {
			id: 7,
			collection_id: 1,
			name: "Inventory",
			description: "Current server inventory",
			content_type: "text/plain",
			template: "{% for item in items %}{{ item.name }}{% endfor %}",
			kind: "export",
			scope_kind: "objects_in_class",
			class_id: 10,
			default_query:
				"name__icontains=server&updated_at__gte=2026-01-01&sort=updated_at.desc",
			include: null,
			relation_context: null,
			default_missing_data_policy: "strict",
			default_limits: null,
			created_at: timestamp,
			updated_at: timestamp,
		};
		const submittedDefaultQueryPatches: Array<{ default_query: string }> = [];
		const task = {
			id: 314,
			kind: "export",
			status: "succeeded",
			created_at: timestamp,
			started_at: timestamp,
			finished_at: timestamp,
			submitted_by: null,
			summary: "Rendered inventory",
			request_redacted_at: null,
			progress: {
				total_items: 2,
				processed_items: 2,
				success_items: 2,
				failed_items: 0,
			},
			links: {
				task: "/api/v1/tasks/314",
				events: "/api/v1/tasks/314/events",
				export: "/api/v1/exports/314",
				export_output: "/api/v1/exports/314/output",
			},
			details: {
				export: {
					output_available: true,
					output_expired: false,
					output_expires_at: "2026-07-27T08:00:00Z",
					output_content_type: "text/plain",
					output_url: "/api/v1/exports/314/output",
					template_name: "Inventory",
					truncated: false,
					warning_count: 0,
				},
			},
		};

		await context.route("**/api/v1/classes?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([
					{
						id: 10,
						name: "Machines",
						collection: {
							id: 1,
							name: "Root",
							description: "",
							parent_collection_id: null,
							created_at: timestamp,
							updated_at: timestamp,
						},
					},
				]),
			});
		});
		await context.route("**/api/v1/export-templates**", async (route) => {
			const pathname = new URL(route.request().url()).pathname;
			if (route.request().method() === "PATCH") {
				const submittedDefaultQueryPatch = route.request().postDataJSON() as {
					default_query: string;
				};
				submittedDefaultQueryPatches.push(submittedDefaultQueryPatch);
				template = {
					...template,
					...submittedDefaultQueryPatch,
					updated_at: "2026-07-26T08:05:00Z",
				};
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify(template),
				});
				return;
			}
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(
					pathname.endsWith(`/${template.id}`) ? template : [template],
				),
			});
		});
		await context.route(
			"**/_hubuum-bff/classes/10/objects?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: "[]",
				});
			},
		);
		await context.route(
			"**/api/v1/classes/10/computed-fields**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify({ definitions: [] }),
				});
			},
		);
		await context.route("**/api/v1/iam/me/computed-fields**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: "[]",
			});
		});
		await context.route("**/reports/7**", async (route) => {
			if (new URL(route.request().url()).pathname !== "/reports/7") {
				await route.fallback();
				return;
			}
			await route.fulfill({
				status: 200,
				contentType: "text/plain",
				body: "Configured inventory report",
			});
		});
		await context.route("**/api/v1/tasks?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([task]),
			});
		});
		await context.route("**/_hubuum-bff/reports/latest", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify({
					results: [
						{
							generatedAt: task.finished_at,
							outputExpiresAt: task.details.export.output_expires_at,
							state: "available",
							taskId: task.id,
							templateId: template.id,
						},
					],
				}),
			});
		});
		await page.goto("/exports?view=history");
		const taskRow = page.getByRole("row").filter({ hasText: "Export #314" });
		const openResult = taskRow.getByRole("link", {
			name: "Open in new tab",
		});
		await expect(openResult).toHaveAttribute("target", "_blank");
		await expect(openResult).toHaveAttribute("rel", "noopener noreferrer");
		await expect(openResult).toHaveAttribute("href", "/reports/runs/314");

		await page.getByRole("tab", { name: /Reports/ }).click();
		const configureReport = page.getByRole("link", {
			name: "Run with changes",
		});
		await expect(configureReport).toHaveAttribute("href", "/exports/reports/7");
		const openReport = page.getByRole("link", { name: "View", exact: true });
		await expect(openReport).toHaveAttribute("href", "/reports/7");
		await expect(openReport).toHaveAttribute("target", "_blank");
		await expect(openReport).toHaveAttribute(
			"data-action-hint",
			/Open the latest acceptable result/,
		);
		await expect(
			page.getByRole("link", { name: "Refresh now" }),
		).toHaveAttribute("href", "/reports/7/refresh");
		const latestExport = page.getByText(/Latest export:/);
		await expect(latestExport).toBeVisible();
		await expect(latestExport).toHaveAttribute(
			"data-action-hint",
			/Stored output is available until/,
		);
		await expect(page.getByText("Class: Machines (#10)")).toBeVisible();
		const savedQuery = page.getByText(/Saved query/);
		await expect(savedQuery).toHaveAttribute(
			"data-action-hint",
			/Filters — Name contains, ignoring case “server”; Updated At greater than or equal to “2026-01-01”\. Sort — Updated At descending\./,
		);
		await expect(savedQuery).not.toHaveAttribute(
			"data-action-hint",
			/__|&|%3D/,
		);
		await expect(page.getByText(/Template:/)).toBeVisible();
		const reportCard = page.locator(".report-card").filter({
			has: page.getByRole("heading", { name: "Inventory" }),
		});
		await reportCard.getByText("More", { exact: true }).click();
		await reportCard
			.getByRole("button", { name: "Edit default query" })
			.click();
		const defaultQueryDialog = page.getByRole("dialog", {
			name: "Edit default query · Inventory",
		});
		await expect(defaultQueryDialog).toBeVisible();
		const serverFiltersButton = defaultQueryDialog.getByRole("button", {
			name: /Server filters/,
		});
		await serverFiltersButton.click();
		const serverFiltersDialog = defaultQueryDialog.getByRole("dialog", {
			name: "Server filters",
		});
		await expect(serverFiltersDialog).toBeVisible();
		const serverFilterField = serverFiltersDialog.getByLabel(
			"Server filter field",
		);
		await expect(
			serverFilterField.locator('option[value="created_at"]'),
		).toHaveText("Created at");
		await expect(
			serverFilterField.locator('option[value="updated_at"]'),
		).toHaveText("Updated at");
		await serverFilterField.selectOption("created_at");
		await expect(
			serverFiltersDialog.getByLabel("Server filter operator"),
		).toContainText("is on or after");
		const [defaultQueryDialogBox, serverFiltersDialogBox] = await Promise.all([
			defaultQueryDialog.boundingBox(),
			serverFiltersDialog.boundingBox(),
		]);
		expect(defaultQueryDialogBox).not.toBeNull();
		expect(serverFiltersDialogBox).not.toBeNull();
		expect(serverFiltersDialogBox?.x).toBeGreaterThanOrEqual(
			defaultQueryDialogBox?.x ?? 0,
		);
		expect(
			(serverFiltersDialogBox?.x ?? 0) + (serverFiltersDialogBox?.width ?? 0),
		).toBeLessThanOrEqual(
			(defaultQueryDialogBox?.x ?? 0) + (defaultQueryDialogBox?.width ?? 0),
		);
		await serverFiltersButton.click();
		await expect(serverFiltersDialog).toBeHidden();
		await defaultQueryDialog
			.getByText("Advanced query parameters", { exact: true })
			.click();
		await defaultQueryDialog
			.getByRole("textbox", { name: "Parameters" })
			.fill("visibility=internal");
		await defaultQueryDialog
			.getByRole("button", { name: "Save default query" })
			.click();
		await expect(defaultQueryDialog).toBeHidden();
		expect(submittedDefaultQueryPatches).toHaveLength(1);
		expect(Object.keys(submittedDefaultQueryPatches[0] ?? {})).toEqual([
			"default_query",
		]);
		expect(submittedDefaultQueryPatches[0]?.default_query).toContain(
			"visibility=internal",
		);
		await expect(
			page.getByText("Default query for “Inventory” saved."),
		).toBeVisible();

		await configureReport.click();
		await expect(page).toHaveURL(/\/exports\/reports\/7$/);
		await expect(
			page.getByRole("heading", { name: "Open the report as designed" }),
		).toBeVisible();
		await expect(
			page.getByRole("link", { name: "View report" }),
		).toHaveAttribute("href", "/reports/7");
		await page.getByText("Change it for this view", { exact: true }).click();
		const customizedFilters = page.getByRole("button", {
			name: /^Server filters/,
		});
		await customizedFilters.click();
		const customizedFiltersDialog = page.getByRole("dialog", {
			name: "Server filters",
		});
		await customizedFiltersDialog
			.getByLabel("Server filter field")
			.selectOption("description");
		await customizedFiltersDialog
			.getByLabel("Server filter value")
			.fill("server");
		await customizedFiltersDialog
			.getByRole("button", { name: "Add filter" })
			.click();
		await expect(customizedFilters).toContainText("3");
		await customizedFilters.click();
		await expect(customizedFiltersDialog).toBeHidden();
		const viewWithChanges = page.getByRole("button", {
			name: "View with changes",
		});
		const refreshWithChanges = page.getByRole("button", {
			name: "Refresh now",
		});
		const copyCustomizedLink = page.getByRole("button", {
			name: "Copy customized link",
		});
		await expect(viewWithChanges).toHaveAttribute(
			"data-action-hint",
			/Open this customized report/,
		);
		await expect(refreshWithChanges).toHaveAttribute(
			"data-action-hint",
			/Generate one fresh customized result/,
		);
		await expect(copyCustomizedLink).toHaveAttribute(
			"data-action-hint",
			/Copy a bookmarkable report URL/,
		);
		await viewWithChanges.hover();
		await expect
			.poll(() =>
				viewWithChanges.evaluate(
					(element) => getComputedStyle(element, "::after").visibility,
				),
			)
			.toBe("visible");
		const duplicateTemplate = page.getByRole("link", { name: "Duplicate" });
		await expect(duplicateTemplate).toHaveAttribute(
			"href",
			"/exports/templates/new?from=7",
		);
		await duplicateTemplate.click();
		await expect(page).toHaveURL(/\/exports\/templates\/new\?from=7$/);
		await expect(
			page.getByRole("heading", { name: "Duplicate Inventory" }),
		).toBeVisible();
		await expect(
			page.getByRole("textbox", { name: "Name", exact: true }),
		).toHaveValue("Inventory copy");
	});

	test("selecting a related class infers its minimum include depth", async ({
		page,
	}) => {
		const timestamp = "2026-07-26T00:00:00Z";
		const collection = {
			id: 7,
			name: "Infrastructure",
			description: "",
			parent_collection_id: null,
			created_at: timestamp,
			updated_at: timestamp,
		};
		const classes = [
			{
				id: 10,
				name: "Hosts",
				description: "",
				collection,
				json_schema: {},
				validate_schema: false,
				created_at: timestamp,
				updated_at: timestamp,
			},
			{
				id: 20,
				name: "Jacks",
				description: "",
				collection,
				json_schema: {},
				validate_schema: false,
				created_at: timestamp,
				updated_at: timestamp,
			},
			{
				id: 30,
				name: "Rooms",
				description: "",
				collection,
				json_schema: {},
				validate_schema: false,
				created_at: timestamp,
				updated_at: timestamp,
			},
		];
		const template = {
			id: 2,
			collection_id: collection.id,
			name: "Hosts with rooms",
			description: "Hydrates rooms for every host",
			content_type: "text/plain",
			template: "{% for item in items %}{{ item.name }}{% endfor %}",
			kind: "export",
			scope_kind: "objects_in_class",
			class_id: 10,
			default_query: null,
			include: null,
			relation_context: null,
			default_missing_data_policy: "strict",
			default_limits: null,
			created_at: timestamp,
			updated_at: timestamp,
		};

		await page.route("**/api/v1/export-templates**", async (route) => {
			const pathname = new URL(route.request().url()).pathname;
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(
					pathname.endsWith("/api/v1/export-templates/2")
						? template
						: [template],
				),
			});
		});
		await page.route("**/api/v1/collections?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify([collection]),
			});
		});
		await page.route("**/api/v1/classes?**", async (route) => {
			await route.fulfill({
				status: 200,
				contentType: "application/json",
				body: JSON.stringify(classes),
			});
		});
		await page.route(
			"**/api/v1/classes/10/related/classes?**",
			async (route) => {
				await route.fulfill({
					status: 200,
					contentType: "application/json",
					body: JSON.stringify([
						{ ...classes[1], collection_id: collection.id, path: [10, 20] },
						{
							...classes[2],
							collection_id: collection.id,
							path: [10, 20, 30],
						},
					]),
				});
			},
		);

		await page.goto("/exports/templates/2");
		await page.getByRole("tab", { name: /4\. Related/ }).click();
		await page.getByRole("button", { name: "Add include" }).click();

		const selectRelatedClass = async (name: string) => {
			await page.getByRole("button", { name: "Find class" }).click();
			await page.getByRole("combobox", { name: "Class name" }).fill(name);
			await page
				.getByRole("listbox", { name: "Find class search results" })
				.getByRole("option")
				.filter({ hasText: name })
				.click();
		};
		const relatedClass = page.getByLabel("Related class");
		const maximumDepth = page.getByLabel("Maximum path depth");
		await selectRelatedClass("Rooms");
		await expect(relatedClass).toHaveValue("30");

		await expect(maximumDepth).toHaveValue("2");
		await expect(maximumDepth).toHaveAttribute("min", "2");
		await expect(
			page.getByText(/This class is 2 relations away/),
		).toBeVisible();

		await maximumDepth.fill("3");
		await selectRelatedClass("Jacks");
		await selectRelatedClass("Rooms");
		await expect(maximumDepth).toHaveValue("3");

		await maximumDepth.fill("");
		await expect(maximumDepth).toHaveValue("2");
	});
});

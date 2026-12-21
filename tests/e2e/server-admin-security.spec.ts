import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
const prefix = "/_hubuum-bff/hubuum";
test.use({ trace: "off", screenshot: "off", video: "off" });
async function login(
	page: Page,
	username = process.env.E2E_USERNAME ?? "admin",
	password = process.env.E2E_PASSWORD,
) {
	await page.goto("/login");
	expect(
		(
			await page.request.post("/_hubuum-bff/auth/login", {
				headers: { Origin: new URL(page.url()).origin },
				data: { username, password, identity_scope: "local" },
			})
		).status(),
	).toBe(200);
}
test.beforeEach(async ({ page }) => {
	test.skip(
		!process.env.E2E_PASSWORD,
		"Requires disposable authenticated server",
	);
	await login(page);
});
test("filters login limits and confirms individual and global release", async ({
	page,
}) => {
	const requests: string[] = [];
	let deleted = 0;
	await page.setViewportSize({ width: 390, height: 844 });
	await page.route(`**${prefix}/api/v0/meta/login-rate-limit**`, (route) => {
		if (route.request().method() === "DELETE") deleted++;
		requests.push(
			`${route.request().method()} ${new URL(route.request().url()).pathname}${new URL(route.request().url()).search}`,
		);
		return route.fulfill({
			json:
				route.request().method() === "GET"
					? {
							config: { enabled: true, backend: "memory" },
							tracked_entries: 2 - deleted,
							locked_entries: deleted ? 0 : 1,
							returned_entries: deleted ? 0 : 1,
							entries: deleted
								? []
								: [
										{
											id: "opaque",
											identifier: "user@example.test / 127.0.0.1",
											scope: "user_ip",
											attempts: 5,
											locked: true,
											locked_for_seconds: 30,
											lockout_level: 2,
										},
									],
						}
					: { released: true, cleared: 2 },
		});
	});
	await page.goto("/admin/security");
	await expect(page.getByText(/tracked;.*shown/)).toBeVisible();
	const panel = page.getByRole("region", {
		name: "Login rate limits",
		exact: true,
	});
	await expect(panel.getByText("30s remaining")).toBeVisible();
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
	await panel
		.getByRole("combobox", { name: "Entries", exact: true })
		.selectOption("all");
	await panel
		.getByRole("combobox", { name: "Scope", exact: true })
		.selectOption("user_ip");
	await panel.getByLabel("Identifier contains").fill("user@");
	await panel.getByRole("button", { name: "Apply filters" }).click();
	await expect
		.poll(() =>
			requests.some(
				(url) =>
					url.includes("include=all") &&
					url.includes("scope=user_ip") &&
					url.includes("q=user%40"),
			),
		)
		.toBe(true);
	await panel.getByRole("button", { name: "Release", exact: true }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Cancel" })
		.click();
	expect(requests.some((x) => x.startsWith("DELETE"))).toBe(false);
	await expect(
		panel.getByRole("button", { name: "Release", exact: true }),
	).toBeFocused();
	await panel.getByRole("button", { name: "Release", exact: true }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Release", exact: true })
		.click();
	await expect
		.poll(() => requests.filter((x) => x.startsWith("DELETE")))
		.toEqual([`DELETE ${prefix}/api/v0/meta/login-rate-limit/opaque`]);
	await expect(panel.getByText("No matching login limits.")).toBeVisible();
	await expect(
		panel.getByRole("button", { name: "Reload limits" }),
	).toBeFocused();
	await panel.getByRole("button", { name: "Clear all limits" }).click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Clear all", exact: true })
		.click();
	await expect
		.poll(() => requests.filter((x) => x.startsWith("DELETE")).length)
		.toBe(2);
	await expect(
		panel.getByRole("button", { name: "Reload limits" }),
	).toBeFocused();
	expect(
		(
			await new AxeBuilder({ page })
				.include('section[aria-label="Login rate limits"]')
				.analyze()
		).violations,
	).toEqual([]);
});
test("retains a settings draft after a conflict and supports merge, JSON Patch, and reset", async ({
	page,
}) => {
	const writes: {
		method: string;
		etag: string;
		contentType: string;
		body: unknown;
	}[] = [];
	let revision = 3;
	let conflict = true;
	await page.route(`**${prefix}/api/v1/iam/principals/42/settings`, (route) => {
		const request = route.request();
		if (request.method() !== "GET") {
			writes.push({
				method: request.method(),
				etag: request.headers()["if-match"],
				contentType: request.headers()["content-type"],
				body: request.postDataJSON(),
			});
			if (conflict) {
				conflict = false;
				return route.fulfill({
					status: 412,
					json: { message: "Settings changed concurrently" },
				});
			}
			revision++;
			if (request.method() === "DELETE") return route.fulfill({ status: 204 });
		}
		return route.fulfill({
			headers: { ETag: `"settings-${revision}"` },
			json: { revision, settings: { theme: "dark" } },
		});
	});
	await page.goto("/admin/security");
	await expect(page.getByText(/tracked;.*shown/)).toBeVisible();
	const panel = page.getByRole("region", {
		name: "Principal settings",
		exact: true,
	});
	await panel
		.getByRole("combobox", { name: "Principal", exact: true })
		.fill("42");
	await panel.getByRole("button", { name: "Inspect settings" }).click();
	await panel.getByLabel("Settings JSON").fill('{"custom":true}');
	async function save() {
		await panel
			.getByRole("button", { name: "Save settings", exact: true })
			.click();
		await page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Save settings", exact: true })
			.click();
	}
	await save();
	await expect(panel.getByRole("alert")).toContainText(
		"Settings changed concurrently",
	);
	await expect(panel.getByLabel("Settings JSON")).toHaveValue(
		'{"custom":true}',
	);
	expect(writes).toHaveLength(1);
	await expect(
		panel.getByRole("button", { name: "Save settings", exact: true }),
	).toBeFocused();
	await panel
		.getByRole("combobox", { name: "Settings operation" })
		.selectOption("merge");
	await panel.getByLabel("Settings JSON").fill('{"custom":null}');
	await save();
	await expect(panel.getByText("Settings saved.")).toBeVisible();
	expect(writes[1]).toMatchObject({
		method: "PATCH",
		etag: '"settings-3"',
		contentType: "application/merge-patch+json",
		body: { custom: null },
	});
	await panel
		.getByRole("combobox", { name: "Settings operation" })
		.selectOption("patch");
	await panel
		.getByLabel("Settings JSON")
		.fill('[{"op":"test","path":"/theme","value":"dark"}]');
	await save();
	await expect.poll(() => writes.length).toBe(3);
	expect(writes[2]).toMatchObject({
		etag: '"settings-4"',
		contentType: "application/json-patch+json",
	});
	await panel
		.getByRole("button", { name: "Reset settings", exact: true })
		.click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Reset settings", exact: true })
		.click();
	await expect.poll(() => writes.length).toBe(4);
	expect(writes[3].method).toBe("DELETE");
});
test("selects a scoped username with the keyboard and inspects only that principal ID", async ({
	page,
}) => {
	const reads: string[] = [];
	await page.route(`**${prefix}/api/v1/iam/users?*`, (route) => {
		const params = new URL(route.request().url()).searchParams;
		const scope = params.get("identity_scope__iequals");
		const users = [
			{ id: 42, name: "alex", identity_scope: "local" },
			{ id: 73, name: "alex", identity_scope: "campus" },
		];
		return route.fulfill({
			json: users.filter(
				(u) =>
					(!params.has("id__in") || String(u.id) === params.get("id__in")) &&
					(!scope || u.identity_scope === scope) &&
					u.name.includes(params.get("name__icontains") ?? ""),
			),
		});
	});
	await page.route(`**${prefix}/api/v1/iam/service-accounts?*`, (route) =>
		route.fulfill({ json: [] }),
	);
	await page.route(`**${prefix}/api/v1/iam/principals/*/settings`, (route) => {
		reads.push(new URL(route.request().url()).pathname);
		return route.fulfill({
			headers: { ETag: '"settings-3"' },
			json: { revision: 3, settings: { theme: "dark" } },
		});
	});
	await page.goto("/admin/security");
	await expect(page.getByText(/tracked;.*shown/)).toBeVisible();
	const panel = page.getByRole("region", { name: "Principal settings" });
	const principal = panel.getByRole("combobox", {
		name: "Principal",
		exact: true,
	});
	const inspect = panel.getByRole("button", { name: "Inspect settings" });
	await principal.fill("alex");
	await expect(
		panel.getByRole("option", { name: /local\/alex.*#42/ }),
	).toBeVisible();
	await expect(
		panel.getByRole("option", { name: /campus\/alex.*#73/ }),
	).toBeVisible();
	await expect(inspect).toBeDisabled();
	await principal.fill("campus/al");
	await expect(panel.getByRole("option")).toHaveCount(1);
	await principal.press("ArrowDown");
	await principal.press("Enter");
	await expect(principal).toHaveValue("campus/alex");
	expect(reads).toEqual([]);
	await inspect.click();
	await expect(
		panel.getByText(/campus\/alex \(#73\) · revision 3/),
	).toBeVisible();
	expect(reads).toEqual([`${prefix}/api/v1/iam/principals/73/settings`]);
	await principal.fill("another");
	await expect(inspect).toBeDisabled();
	await expect(
		panel.getByText(/campus\/alex \(#73\) · revision 3/),
	).toBeVisible();
	await principal.fill("42");
	await principal.press("Tab");
	await expect(principal).toHaveValue("local/alex");
	await expect(inspect).toBeEnabled();
	expect(reads).toHaveLength(1);
});

test("inspects a named collection for a service account and then a scoped group on mobile", async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.route(`**${prefix}/api/v1/collections?*`, (route) =>
		route.fulfill({ json: [{ id: 7, name: "Operations" }] }),
	);
	await page.route(`**${prefix}/api/v1/iam/users?*`, (route) =>
		route.fulfill({ json: [] }),
	);
	await page.route(`**${prefix}/api/v1/iam/service-accounts?*`, (route) =>
		route.fulfill({
			json: [{ id: 56, name: "backup", identity_scope: "local" }],
		}),
	);
	await page.route(`**${prefix}/api/v1/iam/groups?*`, (route) => {
		const params = new URL(route.request().url()).searchParams;
		return route.fulfill({
			json:
				params.get("identity_scope__iequals") === "campus" &&
				params.get("name__icontains") === "ops"
					? [{ id: 3, groupname: "Ops", identity_scope: "campus" }]
					: [],
		});
	});
	const reads: string[] = [];
	await page.route(
		`**${prefix}/api/v1/collections/*/permissions/effective/**`,
		(route) => {
			reads.push(new URL(route.request().url()).pathname);
			return route.fulfill({ json: [] });
		},
	);
	await page.goto("/admin/security");
	await expect(page.getByText(/tracked;.*shown/)).toBeVisible();
	const panel = page.getByRole("region", { name: "Effective permissions" });
	const inspect = panel.getByRole("button", { name: "Inspect permissions" });
	const collection = panel.getByRole("combobox", { name: "Collection" });
	await collection.fill("Oper");
	await panel.getByRole("option", { name: /Operations.*#7/ }).click();
	await expect(collection).toHaveValue("Operations");
	await panel
		.getByRole("combobox", { name: "Principal", exact: true })
		.fill("back");
	const account = panel.getByRole("option", {
		name: /local\/backup.*Service account/,
	});
	await expect(account).toBeVisible();
	expect(
		(
			await new AxeBuilder({ page })
				.include('section[aria-label="Effective permissions"]')
				.analyze()
		).violations,
	).toEqual([]);
	await account.click();
	await inspect.click();
	await expect(
		panel.getByText("Collection Operations · principal local/backup"),
	).toBeVisible();
	await panel
		.getByRole("combobox", { name: "Permission subject" })
		.selectOption("group");
	const group = panel.getByRole("combobox", { name: "Group", exact: true });
	await expect(group).toHaveValue("");
	await expect(inspect).toBeDisabled();
	await expect(panel.getByText(/principal local\/backup/)).toHaveCount(0);
	await group.fill("campus/ops");
	await panel.getByRole("option", { name: /campus\/Ops.*#3/ }).click();
	await inspect.click();
	await expect(
		panel.getByText("Collection Operations · group campus/Ops"),
	).toBeVisible();
	await expect(
		panel.getByText("No effective collection grants."),
	).toBeVisible();
	expect(reads).toEqual([
		`${prefix}/api/v1/collections/7/permissions/effective/principal/56`,
		`${prefix}/api/v1/collections/7/permissions/effective/group/3`,
	]);
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
});

test("inspects effective permissions for a selected group", async ({
	page,
}) => {
	await page.route(
		`**${prefix}/api/v1/collections/7/permissions/effective/group/3`,
		(route) =>
			route.fulfill({
				json: [
					{
						depth: 1,
						inherited: true,
						group: { id: 3, groupname: "Operators" },
						source_collection: { id: 1, name: "Parent" },
						target_collection: { id: 7, name: "Child" },
						permission: {
							id: 8,
							has_read_object: true,
							has_update_object: false,
						},
					},
				],
			}),
	);
	await page.goto("/admin/security");
	await expect(page.getByText(/tracked;.*shown/)).toBeVisible();
	const panel = page.getByRole("region", {
		name: "Effective permissions",
		exact: true,
	});
	await panel.getByRole("combobox", { name: "Collection" }).fill("7");
	await panel
		.getByRole("combobox", { name: "Permission subject" })
		.selectOption("group");
	await panel.getByRole("combobox", { name: "Group", exact: true }).fill("3");
	await panel.getByRole("button", { name: "Inspect permissions" }).click();
	await expect(panel.getByText("Operators (#3)")).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth <= window.innerWidth,
		),
	).toBe(true);
	await expect(panel.getByText("Inherited · depth 1")).toBeVisible();
	await expect(panel.getByText("read object", { exact: true })).toBeVisible();
});
test("manages live principal settings, revokes a user's tokens, and anonymizes the disposable user", async ({
	page,
	browser,
}) => {
	test.setTimeout(90_000);
	const name = `security-${randomUUID()}`;
	const password = randomUUID();
	const origin = new URL(page.url()).origin;
	const headers = { Origin: origin };
	const created = await page.request.post("/_hubuum-bff/credential-mutations", {
		headers,
		data: {
			password: process.env.E2E_PASSWORD,
			path: "/api/v1/iam/users",
			method: "POST",
			body: {
				name,
				password,
				email: "pii@example.test",
				proper_name: "Disposable Person",
			},
			ifMatch: null,
			idempotencyKey: null,
		},
	});
	expect(created.status()).toBe(201);
	const user = await created.json();
	const context = await browser.newContext({ baseURL: origin });
	const member = await context.newPage();
	try {
		await login(member, name, password);
		await page.goto(`/admin/users/${user.id}`);
		const panel = page.getByRole("region", {
			name: "Principal settings",
			exact: true,
		});
		await panel.getByLabel("Settings JSON").fill('{"test_preference":true}');
		await panel
			.getByRole("button", { name: "Save settings", exact: true })
			.click();
		await page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Save settings", exact: true })
			.click();
		await expect(panel.getByText("Settings saved.")).toBeVisible();
		expect(
			(
				await (
					await page.request.get(
						`${prefix}/api/v1/iam/principals/${user.id}/settings`,
					)
				).json()
			).settings,
		).toEqual({ test_preference: true });
		await page
			.getByRole("button", { name: "Revoke all tokens", exact: true })
			.click();
		await page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Revoke all tokens", exact: true })
			.click();
		await expect(
			page.getByText("All tokens for this user have been revoked."),
		).toBeVisible();
		expect((await member.request.get(`${prefix}/api/v1/iam/me`)).status()).toBe(
			401,
		);
		await login(member, name, password);
		await member.goto("/account/tokens");
		await member
			.getByRole("button", { name: "Sign out of all sessions", exact: true })
			.click();
		await member
			.getByRole("alertdialog")
			.getByRole("button", { name: "Sign out of all sessions", exact: true })
			.click();
		await expect(member).toHaveURL(/\/login$/);
		const anon = page.getByRole("region", { name: "User anonymization" });
		await anon
			.getByRole("button", { name: "Anonymize user", exact: true })
			.click();
		await page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Anonymize user", exact: true })
			.click();
		await expect(anon.getByRole("alert")).toBeVisible();
		await anon.getByRole("button", { name: "Reload user revision" }).click();
		await anon
			.getByRole("button", { name: "Anonymize user", exact: true })
			.click();
		await page
			.getByRole("alertdialog")
			.getByRole("button", { name: "Anonymize user", exact: true })
			.click();
		await expect(anon.getByText("User anonymized.")).toBeVisible();
		await expect(page.getByLabel("Display name", { exact: true })).toHaveValue(
			"",
		);
		await expect(page.getByLabel("Email", { exact: true })).toHaveValue("");
		expect(
			(
				await member.request.post("/_hubuum-bff/auth/login", {
					headers,
					data: { username: name, password, identity_scope: "local" },
				})
			).status(),
		).toBe(401);
	} finally {
		await context.close();
		await page.request
			.delete(`${prefix}/api/v1/iam/users/${user.id}`, { headers })
			.catch(() => undefined);
	}
});

test("keeps a settings draft paired with its reviewed revision across background refreshes", async ({
	page,
}) => {
	let revision = 1;
	let reads = 0;
	let submittedEtag: string | undefined;
	await page.route(`**${prefix}/api/v1/iam/principals/42/settings`, (route) => {
		if (route.request().method() !== "GET") {
			submittedEtag = route.request().headers()["if-match"];
			return route.fulfill({
				status: 412,
				json: { message: "Settings changed concurrently" },
			});
		}
		reads++;
		return route.fulfill({
			headers: { ETag: `"settings-${revision}"` },
			json: { revision, settings: { version: revision } },
		});
	});
	await page.goto("/admin/security");
	await expect(page.getByText(/tracked;.*shown/)).toBeVisible();
	const panel = page.getByRole("region", {
		name: "Principal settings",
		exact: true,
	});
	await panel
		.getByRole("combobox", { name: "Principal", exact: true })
		.fill("42");
	await panel.getByRole("button", { name: "Inspect settings" }).click();
	await panel.getByLabel("Settings JSON").fill('{"draft":true}');
	revision = 2;
	const before = reads;
	await page.clock.setFixedTime(new Date(Date.now() + 31_000));
	await page.evaluate(() => window.dispatchEvent(new Event("offline")));
	await page.evaluate(() => window.dispatchEvent(new Event("online")));
	await expect.poll(() => reads).toBeGreaterThan(before);
	await expect(panel.getByText(/Principal #42 · revision 1/)).toBeVisible();
	await panel
		.getByRole("button", { name: "Save settings", exact: true })
		.click();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Save settings", exact: true })
		.click();
	await expect(panel.getByRole("alert")).toContainText(
		"Settings changed concurrently",
	);
	expect(submittedEtag).toBe('"settings-1"');
	await expect(panel.getByLabel("Settings JSON")).toHaveValue('{"draft":true}');
	await panel.getByRole("button", { name: "Reload settings" }).click();
	await expect(panel.getByText(/Principal #42 · revision 2/)).toBeVisible();
	await expect(panel.getByLabel("Settings JSON")).toHaveValue(
		JSON.stringify({ version: 2 }, null, 2),
	);
});

test("anonymization uses the revision reviewed before confirmation", async ({
	page,
}) => {
	let revision = 1;
	let reads = 0;
	let submittedEtag: string | undefined;
	const user = {
		id: 42,
		name: "Reviewed user",
		proper_name: "Reviewed Person",
		email: "reviewed@example.test",
		identity_scope: "local",
		revision: 1,
		created_at: "2026-01-01T00:00:00Z",
		updated_at: "2026-01-01T00:00:00Z",
	};
	await page.route(`**${prefix}/api/v1/iam/users?*`, (route) =>
		route.fulfill({ json: [user] }),
	);
	await page.route(`**${prefix}/api/v1/iam/users/42`, (route) => {
		reads++;
		return route.fulfill({
			headers: { ETag: `"user-${revision}"` },
			json: { ...user, revision },
		});
	});
	await page.route(`**${prefix}/api/v1/iam/users/42/anonymize`, (route) => {
		submittedEtag = route.request().headers()["if-match"];
		return route.fulfill({
			status: 412,
			json: { message: "User changed concurrently" },
		});
	});
	await page.goto("/admin/users/42");
	const panel = page.getByRole("region", {
		name: "User anonymization",
		exact: true,
	});
	await panel
		.getByRole("button", { name: "Anonymize user", exact: true })
		.click();
	await expect(page.getByRole("alertdialog")).toContainText("Reviewed user");
	revision = 2;
	const before = reads;
	await page.clock.setFixedTime(new Date(Date.now() + 31_000));
	await page.evaluate(() => window.dispatchEvent(new Event("offline")));
	await page.evaluate(() => window.dispatchEvent(new Event("online")));
	await expect.poll(() => reads).toBeGreaterThan(before);
	await expect(
		panel.getByRole("button", { name: "Reload user revision" }),
	).toBeEnabled();
	await page
		.getByRole("alertdialog")
		.getByRole("button", { name: "Anonymize user", exact: true })
		.click();
	await expect(panel.getByRole("alert")).toContainText(
		"User changed concurrently",
	);
	expect(submittedEtag).toBe('"user-1"');
});

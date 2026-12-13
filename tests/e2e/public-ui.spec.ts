import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

const viewports = [
	{ name: "mobile", width: 360, height: 800 },
	{ name: "tablet", width: 768, height: 900 },
	{ name: "desktop", width: 1440, height: 1000 },
] as const;

const themes = ["light", "dark"] as const;
const atmospheres = [
	"cobalt",
	"ember",
	"canopy",
	"sunset",
	"golden-hour",
	"clouds",
	"forest",
] as const;

// These released-login layout fixtures deliberately exercise legacy discovery.
// Modern provider/capability behavior is covered in authentication.spec.ts.
test.beforeEach(async ({ page }) => {
	await page.route("**/_hubuum-bff/auth/methods", (route) =>
		route.fulfill({ status: 404, json: { reason: "interaction_unsupported" } }),
	);
});

async function prepareLogin(
	page: Page,
	theme: (typeof themes)[number],
	path = "/login",
) {
	await page.route("**/_hubuum-bff/auth/providers", async (route) => {
		await route.fulfill({
			status: 503,
			contentType: "application/json",
			body: JSON.stringify({ message: "Provider discovery unavailable." }),
		});
	});
	await page.addInitScript((selectedTheme) => {
		window.localStorage.setItem("hubuum.theme", selectedTheme);
		window.localStorage.setItem("hubuum.login.accent", "rose");
		window.localStorage.setItem("hubuum.login.secondary-accent", "rose");
	}, theme);
	await page.goto(path);
	await expect(page.getByRole("form", { name: "Login form" })).toBeVisible();
	await expect(
		page.getByText(
			"Leave blank for local accounts, or enter the configured provider scope.",
		),
	).toBeVisible();
	await page.evaluate(async () => {
		await document.fonts.ready;
	});
}

test.describe("report redirects", () => {
	for (const path of [
		"/reports/7?object_id=42",
		"/reports/7/refresh?max_age=15m",
		"/reports/runs/42",
	]) {
		test(`keeps sign-in for ${path} on the browser origin`, async ({
			page,
			request,
		}) => {
			const response = await request.get(path, {
				maxRedirects: 0,
				headers: {
					"x-forwarded-host": "console.example",
					"x-forwarded-proto": "https",
				},
			});
			const loginPath = `/login?${new URLSearchParams({ next: path })}`;
			expect(response.status()).toBe(307);
			expect(response.headers().location).toBe(loginPath);

			await prepareLogin(page, "light", path);
			await expect(page).toHaveURL(new URL(loginPath, response.url()).href);
		});
	}
});

test.describe("public accessibility", () => {
	test("a sole provider is implicit and password visibility is controllable", async ({
		page,
	}) => {
		await page.route("**/_hubuum-bff/auth/providers", (route) =>
			route.fulfill({ json: { providers: ["local"] } }),
		);
		await page.goto("/login");
		await expect(
			page.getByRole("heading", { name: "Sign in to Hubuum" }),
		).toBeVisible();
		await expect(page.getByText("Hubuum", { exact: true })).toHaveCount(0);
		await expect(
			page.getByRole("form", { name: "Login form" }),
		).toHaveAttribute("data-provider-discovery", "available");
		await expect(
			page.getByRole("combobox", { name: "Authentication provider" }),
		).toHaveCount(0);
		await expect(page.locator('input[name="identity_scope"]')).toHaveValue(
			"local",
		);
		await page.getByLabel("Password", { exact: true }).fill("visibility-test");
		await page.keyboard.press("Tab");
		await expect(
			page.getByRole("button", { name: "Show password" }),
		).toBeFocused();
		await page.keyboard.press("Space");
		await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
			"type",
			"text",
		);
		await expect(
			page.getByRole("button", { name: "Hide password" }),
		).toHaveAttribute("aria-pressed", "true");
		await page.getByRole("button", { name: "Hide password" }).click();
		await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
			"type",
			"password",
		);
		await expect(page.getByLabel("Password", { exact: true })).toHaveValue(
			"visibility-test",
		);
		await expect(
			page.getByRole("button", { name: "Sunset", exact: true }),
		).toBeHidden();
		await page.getByText("Appearance", { exact: true }).click();
		await expect(
			page.getByRole("button", { name: "Sunset", exact: true }),
		).toBeVisible();
	});

	test("each document gets a fresh CSP nonce and rejects untrusted inline scripts", async ({
		page,
		request,
	}) => {
		const first = await request.get("/login");
		const second = await request.get("/login");
		const policy = first.headers()["content-security-policy"];
		const scriptPolicy = policy
			.split(";")
			.find((directive) => directive.trim().startsWith("script-src"));
		expect(scriptPolicy).toContain("'nonce-");
		expect(scriptPolicy).not.toContain("'unsafe-inline'");
		expect(second.headers()["content-security-policy"]).not.toBe(policy);
		await prepareLogin(page, "light");
		await expect(
			page.getByRole("form", { name: "Login form" }),
		).not.toHaveAttribute("data-provider-discovery", "loading");
		await page.getByRole("button", { name: "Show password" }).click();
		await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
			"type",
			"text",
		);
		await page.route("**/login", async (route) => {
			const response = await route.fetch();
			const nonce = response
				.headers()
				["content-security-policy"].match(/'nonce-([^']+)'/)?.[1];
			expect(nonce).toBeTruthy();
			const html = (await response.text()).replace(
				"</body>",
				`<script>document.documentElement.dataset.untrustedScript = 'executed'</script><script nonce="${nonce}">document.documentElement.dataset.trustedScript = 'executed'</script></body>`,
			);
			await route.fulfill({ response, body: html });
		});
		await page.goto("/login");
		await expect(page.locator("html")).toHaveAttribute(
			"data-trusted-script",
			"executed",
		);
		await expect(page.locator("html")).not.toHaveAttribute(
			"data-untrusted-script",
			"executed",
		);
	});

	for (const theme of themes) {
		test(`login has no serious accessibility violations in ${theme} mode`, async ({
			page,
		}) => {
			await prepareLogin(page, theme);
			const results = await new AxeBuilder({ page }).analyze();
			const seriousViolations = results.violations.filter((violation) =>
				["serious", "critical"].includes(violation.impact ?? ""),
			);
			expect(seriousViolations).toEqual([]);
		});
	}

	test("single-line inputs and selects share the same control height", async ({
		page,
	}) => {
		await prepareLogin(page, "light");

		async function measure(density: "comfortable" | "compact") {
			return page.evaluate(async (selectedDensity) => {
				const previousDensity = document.documentElement.dataset.density;
				if (selectedDensity === "compact") {
					document.documentElement.dataset.density = "compact";
				} else {
					delete document.documentElement.dataset.density;
				}

				const fixture = document.createElement("div");
				fixture.style.cssText =
					"position:absolute;left:-10000px;top:0;display:grid;width:320px";
				const input = document.createElement("input");
				const select = document.createElement("select");
				select.append(new Option("Text", "text"));
				const inlineEditTrigger = document.createElement("button");
				inlineEditTrigger.className = "inline-field-edit-trigger";
				inlineEditTrigger.append(
					Object.assign(document.createElement("span"), {
						className: "inline-field-edit-trigger-value",
						textContent: "Editable value",
					}),
				);
				fixture.append(input, select, inlineEditTrigger);
				document.body.append(fixture);
				await new Promise<void>((resolve) =>
					window.requestAnimationFrame(() => resolve()),
				);

				const inputStyle = getComputedStyle(input);
				const selectStyle = getComputedStyle(select);
				const measurement = {
					inputHeight: input.getBoundingClientRect().height,
					inputMinHeight: Number.parseFloat(inputStyle.minHeight),
					selectHeight: select.getBoundingClientRect().height,
					selectMinHeight: Number.parseFloat(selectStyle.minHeight),
					inlineEditHeight: inlineEditTrigger.getBoundingClientRect().height,
					inlineEditWidth: inlineEditTrigger.getBoundingClientRect().width,
					fixtureWidth: fixture.getBoundingClientRect().width,
				};
				fixture.remove();
				if (previousDensity) {
					document.documentElement.dataset.density = previousDensity;
				} else {
					delete document.documentElement.dataset.density;
				}
				return measurement;
			}, density);
		}

		const comfortable = await measure("comfortable");
		const compact = await measure("compact");
		expect(comfortable.inputHeight).toBeCloseTo(comfortable.selectHeight, 1);
		expect(comfortable.inputMinHeight).toBeCloseTo(
			comfortable.selectMinHeight,
			1,
		);
		expect(comfortable.inputHeight).toBeGreaterThanOrEqual(44);
		expect(comfortable.inlineEditWidth).toBeCloseTo(
			comfortable.fixtureWidth,
			1,
		);
		expect(comfortable.inlineEditHeight).toBeGreaterThanOrEqual(34);
		expect(compact.inputHeight).toBeCloseTo(compact.selectHeight, 1);
		expect(compact.inputMinHeight).toBeCloseTo(compact.selectMinHeight, 1);
		expect(compact.inputHeight).toBeLessThan(comfortable.inputHeight);
	});

	test("all palettes keep primary actions and highlighted descriptions readable", async ({
		page,
	}) => {
		await prepareLogin(page, "light");

		for (const theme of themes) {
			for (const atmosphere of atmospheres) {
				const ratios = await page.evaluate(
					({ theme, atmosphere }) => {
						const root = document.documentElement;
						root.dataset.theme = theme;
						root.dataset.atmosphere = atmosphere;
						const style = getComputedStyle(root);
						// Resolve both hex colors and color-mix() to the same sRGB channels.
						const context = document.createElement("canvas").getContext("2d");
						if (!context) throw new Error("Canvas context unavailable");
						const luminance = (token: string) => {
							const color = style.getPropertyValue(token).trim();
							if (!CSS.supports("color", color))
								throw new Error(`Invalid ${token}: ${color}`);
							context.fillStyle = color;
							context.fillRect(0, 0, 1, 1);
							const [r, g, b] = Array.from(
								context.getImageData(0, 0, 1, 1).data,
								(value) => {
									const channel = value / 255;
									return channel <= 0.04045
										? channel / 12.92
										: ((channel + 0.055) / 1.055) ** 2.4;
								},
							);
							return 0.2126 * r + 0.7152 * g + 0.0722 * b;
						};
						const ratio = (text: string, surface: string) => {
							const a = luminance(text);
							const b = luminance(surface);
							return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
						};
						return {
							action: ratio("--accent-contrast", "--accent"),
							description: ratio("--muted", "--accent-soft"),
						};
					},
					{ atmosphere, theme },
				);
				for (const [role, ratio] of Object.entries(ratios)) {
					expect
						.soft(ratio, `${theme} ${atmosphere} ${role} contrast`)
						.toBeGreaterThanOrEqual(4.5);
				}
			}
		}
	});

	for (const viewport of viewports) {
		test(`login layout fits the ${viewport.name} viewport`, async ({
			page,
		}) => {
			await page.setViewportSize(viewport);
			await prepareLogin(page, "light");

			const layout = await page.evaluate(() => {
				const form = document.querySelector<HTMLElement>(
					'form[aria-label="Login form"]',
				);
				const submit = document.querySelector<HTMLElement>(".login-submit");
				const formBounds = form?.getBoundingClientRect();
				const submitBounds = submit?.getBoundingClientRect();
				return {
					bodyWidth: document.body.scrollWidth,
					formLeft: formBounds?.left ?? -1,
					formRight: formBounds?.right ?? Number.POSITIVE_INFINITY,
					submitHeight: submitBounds?.height ?? 0,
					viewportWidth: window.innerWidth,
				};
			});

			expect(layout.bodyWidth).toBeLessThanOrEqual(layout.viewportWidth);
			expect(layout.formLeft).toBeGreaterThanOrEqual(0);
			expect(layout.formRight).toBeLessThanOrEqual(layout.viewportWidth);
			expect(layout.submitHeight).toBeGreaterThanOrEqual(44);
		});
	}

	test("login background choices apply immediately and persist", async ({
		page,
	}) => {
		await prepareLogin(page, "light");
		await page.getByText("Appearance", { exact: true }).click();
		await expect(
			page.getByRole("button", { name: "Sunset", pressed: true }),
		).toBeVisible();
		await expect
			.poll(() =>
				page
					.locator(".login-submit")
					.evaluate((button) => getComputedStyle(button).backgroundColor),
			)
			.toBe("rgb(143, 63, 43)");

		await page.getByRole("button", { name: "Mountains" }).click();
		await expect(
			page.getByRole("button", { name: "Mountains", pressed: true }),
		).toBeVisible();
		await expect
			.poll(() =>
				page.evaluate(() => ({
					background: getComputedStyle(
						document.querySelector(".auth-background") as HTMLElement,
					).backgroundImage,
					buttonColor: getComputedStyle(
						document.querySelector(".login-submit") as HTMLElement,
					).backgroundColor,
					preference: document.documentElement.dataset.loginBackground,
				})),
			)
			.toEqual({
				background: expect.stringContaining("mountains.webp"),
				buttonColor: "rgb(118, 84, 56)",
				preference: "mountains",
			});

		await page.getByRole("button", { name: "Clouds" }).click();
		await expect
			.poll(() =>
				page
					.locator(".login-submit")
					.evaluate((button) => getComputedStyle(button).backgroundColor),
			)
			.toBe("rgb(47, 88, 164)");

		await page.getByRole("button", { name: "Forest", exact: true }).click();
		await expect
			.poll(() =>
				page.evaluate(() => ({
					background: getComputedStyle(
						document.querySelector(".auth-background") as HTMLElement,
					).backgroundImage,
					buttonColor: getComputedStyle(
						document.querySelector(".login-submit") as HTMLElement,
					).backgroundColor,
					preference: document.documentElement.dataset.loginBackground,
				})),
			)
			.toEqual({
				background: expect.stringContaining("forest.webp"),
				buttonColor: "rgb(49, 95, 72)",
				preference: "forest",
			});

		await page.reload();
		await page.getByText("Appearance", { exact: true }).click();
		await expect(
			page.getByRole("button", {
				name: "Forest",
				exact: true,
				pressed: true,
			}),
		).toBeVisible();
	});
});

test.describe("Stillwater design language", () => {
	test("Stillwater is the responsive, accessible product design", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 360, height: 800 });
		await prepareLogin(page, "light");

		const mobile = await page.evaluate(() => {
			const form = document.querySelector<HTMLElement>(
				'form[aria-label="Login form"]',
			);
			const formBounds = form?.getBoundingClientRect();
			return {
				bodyWidth: document.body.scrollWidth,
				designVariant: document.documentElement.dataset.designVariant,
				fontFamily: form ? getComputedStyle(form).fontFamily : "",
				formLeft: formBounds?.left ?? -1,
				formRight: formBounds?.right ?? Number.POSITIVE_INFINITY,
				viewportWidth: window.innerWidth,
			};
		});

		expect(mobile.designVariant).toBe("v6");
		expect(mobile.fontFamily).toContain("Variable");
		expect(mobile.bodyWidth).toBeLessThanOrEqual(mobile.viewportWidth);
		expect(mobile.formLeft).toBeGreaterThanOrEqual(0);
		expect(mobile.formRight).toBeLessThanOrEqual(mobile.viewportWidth);

		const seriousViolations = (
			await new AxeBuilder({ page }).analyze()
		).violations.filter((violation) =>
			["serious", "critical"].includes(violation.impact ?? ""),
		);
		expect(seriousViolations).toEqual([]);
	});

	test("legacy design-study paths redirect to the canonical product", async ({
		page,
	}) => {
		await page.goto("/v2/login");
		await expect(page).toHaveURL(/\/login$/);
	});

	test("seven atmospheres produce fourteen complete, distinct palettes", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await prepareLogin(page, "light");

		const palettes = await page.evaluate((presets) => {
			const root = document.documentElement;
			const specimen = document.createElement("header");
			specimen.className = "topbar card";
			document.body.append(specimen);

			const read = (theme: "light" | "dark", preset: string) => {
				root.dataset.theme = theme;
				root.dataset.atmosphere = preset;
				const rootStyle = getComputedStyle(root);
				return {
					accent: rootStyle.getPropertyValue("--accent").trim(),
					background: rootStyle.getPropertyValue("--bg").trim(),
					card: rootStyle.getPropertyValue("--card").trim(),
					haze: rootStyle.getPropertyValue("--stillwater-haze").trim(),
					ink: rootStyle.getPropertyValue("--ink").trim(),
					navigation: rootStyle.getPropertyValue("--nav-bg").trim(),
					surface: getComputedStyle(specimen).backgroundImage,
				};
			};

			const result = presets.flatMap((preset) => [
				read("light", preset),
				read("dark", preset),
			]);
			specimen.remove();
			return result;
		}, atmospheres);

		for (const palette of palettes) {
			expect(Object.values(palette)).not.toContain("");
		}
		expect(
			new Set(palettes.map((palette) => JSON.stringify(palette))).size,
		).toBe(14);
	});

	test("all light-theme navigation labels keep readable contrast", async ({
		page,
	}) => {
		await page.setViewportSize({ width: 1440, height: 1000 });
		await prepareLogin(page, "light");

		for (const atmosphere of atmospheres) {
			const contrast = await page.evaluate((preset) => {
				document.documentElement.dataset.atmosphere = preset;
				const topbar = document.createElement("header");
				topbar.className = "topbar card";
				const menu = document.createElement("div");
				menu.className = "topology-nav-menu";
				const trigger = document.createElement("button");
				trigger.className = "topology-nav-trigger";
				trigger.textContent = "Administration";
				const surface = document.createElement("span");
				surface.style.background =
					"color-mix(in srgb, var(--accent) 28%, var(--card))";
				menu.append(trigger);
				topbar.append(menu, surface);
				document.body.append(topbar);

				const toRgb = (color: string) => {
					const canvas = document.createElement("canvas");
					canvas.width = 1;
					canvas.height = 1;
					const context = canvas.getContext("2d");
					if (!context) {
						throw new Error("Canvas context unavailable");
					}
					context.fillStyle = color;
					context.fillRect(0, 0, 1, 1);
					return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
				};
				const luminance = (channels: number[]) =>
					channels
						.map((channel) => channel / 255)
						.map((channel) =>
							channel <= 0.04045
								? channel / 12.92
								: ((channel + 0.055) / 1.055) ** 2.4,
						)
						.reduce(
							(total, channel, index) =>
								total + channel * [0.2126, 0.7152, 0.0722][index],
							0,
						);
				const foreground = luminance(toRgb(getComputedStyle(trigger).color));
				const background = luminance(
					toRgb(getComputedStyle(surface).backgroundColor),
				);
				topbar.remove();
				return (
					(Math.max(foreground, background) + 0.05) /
					(Math.min(foreground, background) + 0.05)
				);
			}, atmosphere);

			expect(contrast, atmosphere).toBeGreaterThanOrEqual(4.5);
		}
	});

	test("profile menu remains substantially opaque", async ({ page }) => {
		await prepareLogin(page, "light");

		for (const theme of themes) {
			const opacity = await page.evaluate((selectedTheme) => {
				document.documentElement.dataset.theme = selectedTheme;
				const menu = document.createElement("section");
				menu.className = "user-menu card";
				document.body.append(menu);
				const canvas = document.createElement("canvas");
				canvas.width = 1;
				canvas.height = 1;
				const context = canvas.getContext("2d");
				if (!context) {
					throw new Error("Canvas context unavailable");
				}
				context.clearRect(0, 0, 1, 1);
				context.fillStyle = getComputedStyle(menu).backgroundColor;
				context.fillRect(0, 0, 1, 1);
				const alpha = context.getImageData(0, 0, 1, 1).data[3] / 255;
				menu.remove();
				return alpha;
			}, theme);

			expect(opacity, theme).toBeGreaterThanOrEqual(0.95);
		}
	});
});

test.describe("public visual regression", () => {
	test.skip(
		process.env.VISUAL_REGRESSION !== "1",
		"Pixel snapshots run only in the pinned visual-regression container.",
	);

	for (const viewport of viewports) {
		for (const theme of themes) {
			test(`login ${viewport.name} ${theme}`, async ({ page }) => {
				await page.setViewportSize(viewport);
				await prepareLogin(page, theme);
				// Runner CPU text antialiasing affects about 1.35% of tablet pixels;
				// the stale UI baselines this suite caught differed by at least 3%.
				const maxDiffPixelRatio = viewport.name === "tablet" ? 0.015 : 0.01;
				await expect(page).toHaveScreenshot(
					`login-${viewport.name}-${theme}.png`,
					{
						animations: "disabled",
						fullPage: true,
						maxDiffPixelRatio,
					},
				);
			});
		}
	}

	for (const theme of themes) {
		test(`login forest desktop ${theme}`, async ({ page }) => {
			await page.setViewportSize({ width: 1440, height: 1000 });
			await prepareLogin(page, theme);
			await page.getByText("Appearance", { exact: true }).click();
			await page.getByRole("button", { name: "Forest", exact: true }).click();
			await page.getByText("Appearance", { exact: true }).click();
			await expect(page.locator(".auth-background")).toHaveCSS(
				"background-image",
				/forest\.webp/,
			);
			await expect(page).toHaveScreenshot(`login-forest-desktop-${theme}.png`, {
				animations: "disabled",
				fullPage: true,
				maxDiffPixelRatio: 0.01,
			});
		});
	}
});

import type { Page } from "@playwright/test";

export async function isolatePreferences(page: Page) {
	// A pagehide keepalive can outlive a Playwright route. Stub the write
	// before dispatch so concurrent tests never inherit this tab's changes.
	await page.addInitScript(() => {
		const original = window.fetch;
		window.fetch = async (input, init) => {
			if (input === "/_hubuum-bff/settings" && init?.method === "PATCH") {
				return new Response(null, { status: 204 });
			}
			return original(input, init);
		};
	});
}

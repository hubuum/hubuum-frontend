import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getTemplateHistory = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api/generated/client", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/api/generated/client")>()),
	getApiV1ExportTemplatesByTemplateIdHistory: getTemplateHistory,
}));

import {
	listReportTemplateHistory,
	fetchReportOutput,
	REPORT_PREVIEW_MAX_BYTES,
} from "@/lib/api/reporting";

describe("listReportTemplateHistory", () => {
	beforeEach(() => {
		getTemplateHistory.mockReset();
		getTemplateHistory.mockResolvedValue({
			data: [],
			headers: new Headers(),
			status: 200,
		});
	});

	it("orders versions by the server-supported descending history id", async () => {
		await expect(listReportTemplateHistory(42)).resolves.toEqual({
			items: [],
			nextCursor: null,
		});

		expect(getTemplateHistory).toHaveBeenCalledWith(
			42,
			{
				cursor: undefined,
				include_total: false,
				limit: 50,
				sort: "-history_id",
			},
			{ credentials: "include" },
		);
	});
});

describe("explicit export preview", () => {
	afterEach(() => vi.unstubAllGlobals());

	it.each([
		[404, /unavailable or inaccessible/],
		[410, /expired/],
	] as const)("explains HTTP %s", async (status, message) => {
		vi.stubGlobal("fetch", async () => new Response(null, { status }));
		await expect(fetchReportOutput(1)).rejects.toThrow(message);
	});

	it("cancels oversized streams even without a declared length", async () => {
		const cancel = vi.fn();
		const stream = new ReadableStream({
			start(controller) {
				controller.enqueue(new Uint8Array(REPORT_PREVIEW_MAX_BYTES));
				controller.enqueue(new Uint8Array(1));
			},
			cancel,
		});
		vi.stubGlobal("fetch", async () => new Response(stream));
		await expect(fetchReportOutput(1)).rejects.toThrow(/1 MiB/);
		expect(cancel).toHaveBeenCalledOnce();
	});

	it("keeps server warnings, split UTF-8 sequences and the expected UUID", async () => {
		const bytes = new TextEncoder().encode("ø");
		const stream = new ReadableStream({
			start(controller) {
				controller.enqueue(bytes.slice(0, 1));
				controller.enqueue(bytes.slice(1));
				controller.close();
			},
		});
		const fetch = vi.fn<typeof globalThis.fetch>(
			async () =>
				new Response(stream, {
					headers: {
						"Content-Type": "text/csv",
						"x-hubuum-export-truncated": "true",
						"x-hubuum-export-warnings": "2",
					},
				}),
		);
		vi.stubGlobal("fetch", fetch);
		const uuid = "00000000-0000-4000-8000-000000000123";
		await expect(fetchReportOutput(1, "text/csv", uuid)).resolves.toMatchObject(
			{ text: "ø", warningCount: 2, truncated: true },
		);
		expect(
			new Headers(fetch.mock.calls[0][1]?.headers).get(
				"X-Hubuum-Expected-Task-Identity",
			),
		).toBe(uuid);
	});
});

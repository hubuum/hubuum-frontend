import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import receipts from "../../../tests/fixtures/workload/task_submission_outcomes.json";
import cases from "../../../tests/fixtures/workload/workload.json";
import { artifactRoute } from "@/lib/api/artifact-response";
import { artifactDownloadHref } from "@/lib/api/frontend";
import type { TaskResponse } from "@/lib/api/generated/models";
import { privateProxyResponse } from "@/lib/api/proxy-response";
import { fetchTasks } from "@/lib/api/tasking";
import {
	fetchLifecycleCapabilities,
	submissionError,
	taskActivity,
	taskArchiveResult,
	taskIdentity,
	taskItemCount,
} from "@/lib/api/workload";
import { parseTaskFilters } from "@/lib/task-discovery";

afterEach(() => vi.unstubAllGlobals());

const digest = (bytes: string) =>
	`sha-256=:${createHash("sha256").update(bytes).digest("base64")}:`;
const proxy = (response: Response, kind = "exports") =>
	privateProxyResponse(response, "safe-id", {
		artifact: artifactRoute(`/api/v1/${kind}/42/output`),
		attachment: true,
	});

it("streams the original response through the authenticated BFF", async () => {
	expect(artifactDownloadHref("exports", 42)).toBe(
		"/_hubuum-bff/hubuum/api/v1/exports/42/output?download=1",
	);
	const upstream = new Response("abc", {
		headers: {
			"content-digest": digest("abc"),
			"content-length": "3",
			"content-type": "text/csv",
			"set-cookie": "private=1",
		},
	});
	const response = proxy(upstream);
	expect(response.headers.get("content-disposition")).toBe(
		'attachment; filename="export-42.csv"',
	);
	expect(response.headers.get("content-digest")).toBe(digest("abc"));
	expect(response.headers.get("content-length")).toBe("3");
	expect(response.headers.has("set-cookie")).toBe(false);
	expect(await response.text()).toBe("abc");
});

it("checks an empty backup against the legacy digest", async () => {
	const response = proxy(
		new Response("", {
			headers: {
				"content-length": "0",
				digest: `sha-256=${createHash("sha256").digest("base64")}`,
			},
		}),
		"backups",
	);
	expect(response.status).toBe(200);
	expect(await response.text()).toBe("");
});

it("streams format 12 unchanged with all three server digest headers", async () => {
	const bytes =
		'{"backup_version":12, "history":{"export_artifacts":[]},"source_version":"ø"}\n';
	const hash = createHash("sha256").update(bytes).digest();
	const response = proxy(
		new Response(bytes, {
			headers: {
				"content-digest": digest(bytes),
				digest: `sha-256=${hash.toString("base64")}`,
				"x-hubuum-backup-sha256": hash.toString("hex"),
				"content-length": String(Buffer.byteLength(bytes)),
				"content-encoding": "identity",
			},
		}),
		"backups",
	);
	expect(await response.text()).toBe(bytes);
});

it("limits read-ahead for a slow consumer and cancels upstream", async () => {
	let reads = 0;
	const cancel = vi.fn();
	const source = new ReadableStream<Uint8Array>({
		pull(controller) {
			reads++;
			controller.enqueue(new Uint8Array(65536));
		},
		cancel,
	});
	const reader = proxy(new Response(source)).body?.getReader();
	await reader?.read();
	await new Promise((resolve) => setTimeout(resolve, 10));
	expect(reads).toBeLessThanOrEqual(5);
	await reader?.cancel();
	await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
});

it.each([
	["wrong digest", "3", digest("bad")],
	["short response", "4", digest("abc")],
	["overrun", "2", digest("abc")],
])("rejects %s before releasing the final bytes", async (_, length, sha) => {
	const response = proxy(
		new Response("abc", {
			headers: { "content-length": length, "content-digest": sha },
		}),
	);
	await expect(response.body?.getReader().read()).rejects.toThrow(/corrupt/);
});

it("fails closed on interrupted transport", async () => {
	let pulls = 0;
	const source = new ReadableStream<Uint8Array>({
		pull(controller) {
			if (++pulls === 2) controller.error(new Error("interrupted"));
			else controller.enqueue(new Uint8Array(10));
		},
	});
	await expect(proxy(new Response(source)).arrayBuffer()).rejects.toThrow(
		"interrupted",
	);
});

it.each<Record<string, string>>([
	{ "content-encoding": "gzip" },
	{ "content-range": "bytes 0-1/5" },
	{ "content-digest": "sha-256=:bad:" },
	{ "content-digest": digest("abc"), "x-hubuum-backup-sha256": "0".repeat(64) },
])("rejects inconsistent metadata %j", (headers) => {
	expect(proxy(new Response("abc", { headers })).status).toBe(502);
});

it.each([403, 404, 410])(
	"keeps HTTP %i errors out of attachments",
	async (status) => {
		const response = proxy(
			Response.json(
				{ message: "no output" },
				{ status, headers: { "content-disposition": "attachment" } },
			),
		);
		expect(response.status).toBe(status);
		expect(response.headers.has("content-disposition")).toBe(false);
	},
);

it.each([
	[404, "unsupported"],
	[403, "unauthorized"],
	[200, "disabled"],
] as const)("handles discovery %i", async (status, expected) => {
	vi.stubGlobal(
		"fetch",
		vi
			.fn()
			.mockResolvedValue(
				Response.json({ task_discovery: "disabled" }, { status }),
			),
	);
	expect(
		(await fetchLifecycleCapabilities(new AbortController().signal))
			.task_discovery,
	).toBe(expected);
});

it.each([
	[undefined, "unknown"],
	["future_mode", "unknown"],
	["available", "available"],
] as const)(
	"keeps discovery %s independent of partial administration limits",
	async (value, expected) => {
		vi.stubGlobal(
			"fetch",
			vi.fn(async () =>
				Response.json({
					task_discovery: value,
					history_management: {
						max_preview_rows: 100,
						max_request_bytes: "unknown",
					},
				}),
			),
		);
		expect(
			await fetchLifecycleCapabilities(new AbortController().signal),
		).toMatchObject({
			task_discovery: expected,
			history_management: { max_preview_rows: 100 },
		});
	},
);

it("preserves collection, archive result and UUID filters on a task page", async () => {
	const task = { ...cases.waiting, acknowledged: false };
	const fetch = vi.fn<typeof globalThis.fetch>(async () =>
		Response.json([task]),
	);
	vi.stubGlobal("fetch", fetch);
	const params = new URLSearchParams({
		task_identity: task.task_identity,
		collection_id: "7",
		kind: "archive_query",
		output_state: "not_produced",
	});
	const { filters, errors } = parseTaskFilters(params);
	expect(errors).toEqual([]);
	expect((await fetchTasks({ filters, cursor: "next" })).tasks).toEqual([task]);
	const url = new URL(
		String(fetch.mock.calls[0][0]),
		"https://frontend.example",
	);
	expect(Object.fromEntries(url.searchParams)).toMatchObject({
		...Object.fromEntries(params),
		cursor: "next",
	});
});

it("keeps the archive result window separate from the execution deadline", () => {
	const archive_result = {
		state: "available",
		expires_at: "2026-12-08T12:00:00Z",
	};
	const task = { ...cases.waiting, archive_result } as unknown as TaskResponse;
	expect(taskArchiveResult(task)).toEqual(archive_result);
	archive_result.expires_at = "invalid";
	expect(taskArchiveResult(task)).toBeUndefined();
});

it("preserves an unknown wait without showing a false denominator", () => {
	const task = cases.waiting as unknown as TaskResponse;
	expect(taskActivity(task)?.label).toBe("Waiting");
	expect(taskItemCount(task)).toBe("8 items · total unknown");
	expect(taskIdentity(task)).toBe(cases.waiting.task_identity);
	expect(
		parseTaskFilters(
			new URLSearchParams({
				task_identity: cases.waiting.task_identity,
				status: "waiting",
			}),
		).errors,
	).toEqual([]);
	expect(
		parseTaskFilters(new URLSearchParams("task_identity=bad")).errors,
	).toHaveLength(1);
});

it.each(Object.values(receipts))(
	"recognizes protected receipts for $body.reason",
	({ status, body }) => {
		expect(
			submissionError(
				{ data: body, status, headers: new Headers() },
				"fallback",
			),
		).toMatch(/original task|No new work/);
	},
);

it("keeps an expired receipt's task UUID for follow-up", () => {
	const { status, body } = receipts.expired_details;
	expect(
		submissionError({ data: body, status, headers: new Headers() }, "fallback"),
	).toContain(body.task_identity);
});

it("avoids suggesting a retry when the server marks a refusal final", () => {
	const data = { reason: "future_limit", retryable: false };
	const headers = new Headers({ "retry-after": "9" });
	expect(
		submissionError({ data, status: 429, headers }, "fallback"),
	).not.toMatch(/again/);
});

it.each([
	[409, "legacy_request_unverifiable", "original task"],
	[429, "task_capacity_cumulative_work", "Reduce"],
	[429, "task_capacity_resident_bytes", "storage is full"],
	[503, "api_capacity_identity_unavailable", "recover"],
	[503, "task_capacity_reconciliation_required", "recover"],
	[413, "api_capacity_output_bytes", "Reduce"],
	[422, "api_capacity_deadline_exceeded", "Reduce"],
	[413, "api_capacity_deadline_exceeded", "fallback"],
	[503, "future_identity_unavailable", "fallback"],
	[410, "legacy_request_unverifiable", "fallback"],
] as const)(
	"matches HTTP %i with the exact reason %s",
	(status, reason, expected) => {
		const message = submissionError(
			{ data: { reason }, status, headers: new Headers() },
			"fallback",
		);
		expect(message).toContain(expected);
	},
);

it("keeps the server's exact source limit", () => {
	const data = {
		reason: "api_capacity_source_bytes",
		message: "Reduce the source below 64 MiB.",
	};
	expect(
		submissionError({ data, status: 413, headers: new Headers() }, "fallback"),
	).toEqual(data.message);
});

it("does not offer a timed retry for a permanent work limit", () => {
	const headers = new Headers({ "retry-after": "9" });
	const data = { reason: "task_capacity_cumulative_work" };
	expect(
		submissionError({ data, status: 429, headers }, "fallback"),
	).not.toContain("9 seconds");
});

it.each([429, 503])("retains actionable HTTP %i diagnostics", (status) => {
	const headers = new Headers({
		"retry-after": "9",
		"x-request-id": "ref",
		"set-cookie": "private",
	});
	const response = proxy(
		Response.json(
			status === 503 ? cases.capacity : { reason: "future_reason" },
			{ status, headers },
		),
	);
	const message = submissionError(
		{
			headers: response.headers,
			data: status === 503 ? cases.capacity : {},
			status,
		},
		"fallback",
	);
	expect(message).toContain("9 seconds");
	expect(message).toContain("safe-id");
	expect(message).not.toContain("private");
});

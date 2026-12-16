import { createHash } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import receipts from "../../../tests/fixtures/workload/task_submission_outcomes.json";
import cases from "../../../tests/fixtures/workload/workload.json";
import { artifactRoute } from "@/lib/api/artifact-response";
import { artifactDownloadHref } from "@/lib/api/frontend";
import type { TaskResponse } from "@/lib/api/generated/models";
import { privateProxyResponse } from "@/lib/api/proxy-response";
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

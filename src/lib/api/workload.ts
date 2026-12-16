import { z } from "zod";
import { getApiErrorMessage } from "@/lib/api/errors";
import { hubuumBffPath } from "@/lib/api/frontend";
import type { TaskResponse } from "@/lib/api/generated/models";

const discovery = z.object({
	task_discovery: z.enum([
		"available",
		"disabled",
		"unsupported",
		"unconfigured",
	]),
	history_management: z
		.object({
			max_request_bytes: z.number().int().nonnegative(),
			max_preview_rows: z.number().int().nonnegative(),
		})
		.nullish(),
});

export async function fetchLifecycleCapabilities(signal: AbortSignal) {
	const response = await fetch(hubuumBffPath("/api/v1/config/lifecycle"), {
		credentials: "include",
		cache: "no-store",
		signal,
	});
	if (response.status === 404)
		return { task_discovery: "unsupported" } as const;
	if (response.status === 401 || response.status === 403)
		return { task_discovery: "unauthorized" } as const;
	if (!response.ok) throw new Error("Could not load lifecycle capabilities.");
	return discovery.parse(await response.json());
}

const observation = z.object({
	phase: z.string(),
	wait_reason: z.string().nullish(),
	wait_operation: z.string().nullish(),
	updated_at: z.iso.datetime({ offset: true }),
});

export function taskActivity(task: TaskResponse) {
	const parsed = observation.safeParse(
		"observation" in task.progress ? task.progress.observation : null,
	);
	if (!parsed.success) return null;
	const { phase, wait_reason, wait_operation, updated_at } = parsed.data;
	let label: string;
	switch (phase) {
		case "waiting":
			if (wait_reason === "awaiting_claim") label = "Waiting for a worker";
			else if (wait_reason !== "awaiting_resume") label = "Waiting";
			else if (wait_operation === "archive_retrieval")
				label = "Waiting for archived data";
			else if (
				wait_operation === "warm_source_retirement" ||
				wait_operation === "warm_migration_source_retirement"
			)
				label = "Waiting for source cleanup";
			else label = "Waiting to resume";
			break;
		case "cancellation_pending":
			label = "Cancellation pending";
			break;
		case "validating":
			label = "Validating";
			break;
		case "processing":
			label = "Processing";
			break;
		case "finished":
			label = "Finished";
			break;
		default:
			label = "Activity unavailable";
	}
	return { label, updatedAt: updated_at };
}

const archiveResult = z.discriminatedUnion("state", [
	z.object({ state: z.literal("not_produced") }),
	z.object({
		state: z.enum(["available", "expired"]),
		expires_at: z.iso.datetime({ offset: true }),
	}),
]);

export function taskArchiveResult(task: TaskResponse) {
	return archiveResult.safeParse(
		"archive_result" in task ? task.archive_result : null,
	).data;
}

export function taskIdentity(task: TaskResponse) {
	return z.guid().safeParse("task_identity" in task ? task.task_identity : null)
		.data;
}

export function taskItemCount({ progress }: TaskResponse) {
	const { processed_items: done, total_items: total } = progress;
	return total > 0 && total >= done
		? `${done} / ${total} items`
		: `${done} items · total unknown`;
}

const diagnostic = z.object({
	reason: z.string().optional(),
	retryable: z.boolean().optional(),
});
export function submissionError(
	response: { status: number; data: unknown; headers: Headers },
	fallback: string,
) {
	const { status, data, headers } = response;
	const parsed = diagnostic.safeParse(data);
	const { reason, retryable } = parsed.data ?? {};
	let message = getApiErrorMessage(data, fallback);
	if (status === 410 && reason === "task_details_expired") {
		message =
			"The server recognized this submission. Its task details expired. No new work was created.";
	} else if (status === 409 && reason === "idempotency_key_reserved") {
		message = "This submission key is still reserved. No new work was created.";
	} else if (status === 409 && reason === "idempotency_key_conflict") {
		message =
			"This key belongs to a different request. Check the original task before submitting again.";
	} else if (
		(status === 413 || status === 422) &&
		reason?.startsWith("api_capacity_")
	) {
		message =
			"This request exceeds a server limit. Reduce its scope before trying again.";
	} else if (status === 429 || status === 503) {
		if (
			reason?.endsWith("_reconciliation_required") ||
			reason?.endsWith("_identity_unavailable")
		) {
			message =
				"The server needs to recover before it can accept work. Contact an administrator if this continues.";
		} else if (status === 429)
			message = "The server cannot accept more work right now.";
		const delay = headers.get("retry-after");
		if (retryable !== false && delay && /^\d{1,9}$/.test(delay))
			message += ` Try again in ${delay} seconds.`;
		else if (retryable !== false && status === 429)
			message += "Wait before trying again.";
	}
	const reference =
		headers.get("x-correlation-id") ?? headers.get("x-request-id");
	if (reference && /^[A-Za-z0-9_.:-]{1,128}$/.test(reference))
		message += ` Reference ${reference}.`;
	return message;
}

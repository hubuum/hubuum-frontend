import { z } from "zod";
import { getApiErrorMessage } from "@/lib/api/errors";
import { hubuumBffPath } from "@/lib/api/frontend";
import type { TaskResponse } from "@/lib/api/generated/models";
import { normalizeTaskIdentity } from "@/lib/task-discovery";

const limit = z.number().int().nonnegative().optional().catch(undefined);
const discovery = z.object({
	task_discovery: z
		.enum(["available", "disabled", "unsupported", "unconfigured", "unknown"])
		.catch("unknown"),
	history_management: z
		.object({
			max_request_bytes: limit,
			max_preview_rows: limit,
		})
		.nullish()
		.catch(undefined),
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
	z.object({ state: z.literal("unknown") }),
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

export function taskHref(task: Pick<TaskResponse, "id">) {
	return `/tasks/${taskIdentity(task) ?? task.id}`;
}

export function taskIdentity(task: Pick<TaskResponse, "id">) {
	return normalizeTaskIdentity(
		"task_identity" in task ? task.task_identity : null,
	);
}

export function hasTaskTotal(progress: TaskResponse["progress"]) {
	return (
		progress.total_items > 0 && progress.total_items >= progress.processed_items
	);
}

export function taskItemCount({ progress }: TaskResponse) {
	const { processed_items: done, total_items: total } = progress;
	return hasTaskTotal(progress)
		? `${done} / ${total} items`
		: `${done} items · total unknown`;
}

const diagnostic = z.object({
	reason: z.string().optional().catch(undefined),
	retryable: z.boolean().optional().catch(undefined),
	task_identity: z.unknown().optional(),
});

const capacityLimits = new Set([
	"api_capacity_input_bytes",
	"api_capacity_output_bytes",
	"api_capacity_candidates",
	"api_capacity_source_bytes",
]);
const recoveryReasons = new Set([
	"task_capacity_identity_unavailable",
	"task_capacity_reconciliation_required",
	"api_capacity_identity_unavailable",
	"api_capacity_reconciliation_required",
]);

export function submissionError(
	response: { status: number; data: unknown; headers: Headers },
	fallback: string,
) {
	const { status, data, headers } = response;
	const parsed = diagnostic.safeParse(data);
	const { reason, retryable } = parsed.data ?? {};
	const serverMessage = getApiErrorMessage(data, "");
	let message = serverMessage || fallback;
	if (status === 410 && reason === "task_details_expired") {
		message =
			"The server recognized this submission. Its task details expired. No new work was created.";
		const identity = normalizeTaskIdentity(parsed.data?.task_identity);
		if (identity) message += ` Task UUID ${identity}.`;
	} else if (status === 409 && reason === "idempotency_key_reserved") {
		message = "This submission key is still reserved. No new work was created.";
	} else if (status === 409 && reason === "idempotency_key_conflict") {
		message =
			"This key belongs to a different request. Check the original task before submitting again.";
	} else if (status === 409 && reason === "legacy_request_unverifiable") {
		message =
			"The server recognized an older submission but could not verify its request. Check the original task before submitting again.";
	} else if (
		(status === 413 && reason && capacityLimits.has(reason)) ||
		(status === 422 && reason === "api_capacity_deadline_exceeded")
	) {
		// Preserve the server's exact candidate or byte limit when supplied.
		message =
			serverMessage ||
			"This request exceeds a server limit. Reduce its scope before trying again.";
	} else if (status === 429 && reason === "task_capacity_cumulative_work") {
		message =
			"This task exceeds the work budget. Reduce the request or ask an administrator to review the policy.";
	} else if (status === 429 || status === 503) {
		const delay = headers.get("retry-after");
		const retryDelay =
			retryable !== false && delay && /^\d{1,9}$/.test(delay) ? delay : null;
		if (status === 503 && reason && recoveryReasons.has(reason)) {
			message =
				"The server needs to recover before it can accept work. Contact an administrator if this continues.";
		} else if (status === 429 && reason === "task_capacity_resident_bytes") {
			message =
				"Task storage is full. Wait for retained content to be cleaned up.";
		} else if (status === 429 && !serverMessage) {
			message = "The server cannot accept more work right now.";
			if (retryable !== false && !retryDelay)
				message += " Wait before trying again.";
		}
		if (retryDelay) message += ` Try again in ${retryDelay} seconds.`;
	}
	const reference =
		headers.get("x-correlation-id") ?? headers.get("x-request-id");
	if (reference && /^[A-Za-z0-9_.:-]{1,128}$/.test(reference))
		message += ` Reference ${reference}.`;
	return message;
}

import { taskTimeMs } from "@/lib/task-time";
import {
	hasTaskTotal,
	submissionError,
	taskActivity,
	taskIdentity,
} from "@/lib/api/workload";
import type { CursorPage } from "@/lib/api/cursor-pages";
import { expectArrayPayload, getApiErrorMessage } from "@/lib/api/errors";
import { hubuumBffPath, EXPECTED_TASK_HEADER } from "@/lib/api/frontend";
import {
	getApiV1ImportsByTaskIdResults,
	getApiV1TasksByTaskId,
	getApiV1TasksByTaskIdEvents,
	postApiV1Imports,
	postApiV1TasksByTaskIdCancel,
} from "@/lib/api/generated/client";
import type {
	ImportRequest,
	ImportTaskResultResponse,
	TaskEventResponse,
	TaskCancelRequest,
	TaskKind,
	TaskResponse,
	TaskStatus,
} from "@/lib/api/generated/models";
import { acquireOperationIdempotencyKey } from "@/lib/operation-idempotency";
import { normalizeTaskIdentity, type TaskFilters } from "@/lib/task-discovery";

export type {
	ImportRequest,
	ImportTaskResultResponse as ImportResult,
	TaskEventResponse as TaskEvent,
	TaskKind,
	TaskResponse as TaskRecord,
	TaskStatus,
};

type FetchTasksOptions = {
	filters?: TaskFilters;
	cursor?: string;
	kind?: TaskKind;
	limit?: number;
	sort?: string;
	status?: TaskStatus;
	submittedBy?: number;
};

export type TaskListPage = {
	nextCursor: string | null;
	tasks: TaskResponse[];
};

export type TaskActivitySummary = {
	activeTasks: number;
	failedTasks: number;
	oldestActiveAt: string | null;
	oldestQueuedAt: string | null;
	partiallySucceededTasks: number;
	queuedTasks: number;
	runningTasks: number;
	totalLoaded: number;
	validatingTasks: number;
};

export function isTerminalTaskStatus(
	status: TaskStatus | null | undefined,
): boolean {
	return (
		status === "succeeded" ||
		status === "failed" ||
		status === "partially_succeeded" ||
		status === "cancelled"
	);
}

export type TaskStatusTone = "neutral" | "success" | "danger" | "accent";

export function getTaskStatusTone(
	status: TaskStatus | null | undefined,
): TaskStatusTone {
	if (status === "succeeded") {
		return "success";
	}
	if (status === "failed" || status === "cancelled") {
		return "danger";
	}
	if (status === "partially_succeeded") {
		return "accent";
	}
	return "neutral";
}

export function getTaskProgressPercent(
	task: Pick<TaskResponse, "progress" | "status"> | null | undefined,
): number | undefined {
	if (!task || !hasTaskTotal(task.progress)) return undefined;
	if (isTerminalTaskStatus(task.status)) {
		return 100;
	}
	return Math.round(
		(task.progress.processed_items / task.progress.total_items) * 100,
	);
}

function formatDuration(milliseconds: number): string {
	if (milliseconds < 1000) {
		return `${Math.round(milliseconds)} ms`;
	}
	if (milliseconds < 10_000) {
		return `${(milliseconds / 1000).toFixed(1).replace(/\.0$/, "")} s`;
	}
	if (milliseconds < 60_000) {
		return `${Math.floor(milliseconds / 1000)} s`;
	}

	const totalSeconds = Math.floor(milliseconds / 1000);
	const seconds = totalSeconds % 60;
	const totalMinutes = Math.floor(totalSeconds / 60);
	const minutes = totalMinutes % 60;
	const totalHours = Math.floor(totalMinutes / 60);
	const hours = totalHours % 24;
	const days = Math.floor(totalHours / 24);

	if (days > 0) {
		return `${days}d ${hours}h ${minutes}m`;
	}
	if (totalHours > 0) {
		return `${totalHours}h ${minutes}m ${seconds}s`;
	}
	return `${totalMinutes}m ${seconds}s`;
}

export function formatTaskElapsedTime(
	task:
		| Pick<TaskResponse, "finished_at" | "started_at" | "status">
		| null
		| undefined,
	now: number,
): string {
	if (!task?.started_at) {
		return "Not started";
	}

	const startedAt = taskTimeMs(task.started_at);
	const finishedAt = task.finished_at
		? taskTimeMs(task.finished_at)
		: isTerminalTaskStatus(task.status)
			? Number.NaN
			: now;
	const runtime = finishedAt - startedAt;

	if (Number.isNaN(startedAt) || Number.isNaN(finishedAt) || runtime < 0) {
		return "n/a";
	}

	return formatDuration(runtime);
}

function earlierTimestamp(
	current: string | null,
	candidate: string | null | undefined,
): string | null {
	if (!candidate) {
		return current;
	}
	if (!current) {
		return candidate;
	}

	const currentTime = taskTimeMs(current);
	const candidateTime = taskTimeMs(candidate);

	if (Number.isNaN(currentTime) || Number.isNaN(candidateTime)) {
		return candidate < current ? candidate : current;
	}

	return candidateTime < currentTime ? candidate : current;
}

export function summarizeTaskActivity(
	tasks: readonly Pick<TaskResponse, "created_at" | "started_at" | "status">[],
): TaskActivitySummary {
	const summary: TaskActivitySummary = {
		activeTasks: 0,
		failedTasks: 0,
		oldestActiveAt: null,
		oldestQueuedAt: null,
		partiallySucceededTasks: 0,
		queuedTasks: 0,
		runningTasks: 0,
		totalLoaded: tasks.length,
		validatingTasks: 0,
	};

	for (const task of tasks) {
		if (!isTerminalTaskStatus(task.status)) {
			summary.activeTasks += 1;
			summary.oldestActiveAt = earlierTimestamp(
				summary.oldestActiveAt,
				task.started_at ?? task.created_at,
			);
		}

		if (task.status === "queued") {
			summary.queuedTasks += 1;
			summary.oldestQueuedAt = earlierTimestamp(
				summary.oldestQueuedAt,
				task.created_at,
			);
		}
		if (task.status === "validating") {
			summary.validatingTasks += 1;
		}
		if (task.status === "running") {
			summary.runningTasks += 1;
		}
		if (task.status === "failed") {
			summary.failedTasks += 1;
		}
		if (task.status === "partially_succeeded") {
			summary.partiallySucceededTasks += 1;
		}
	}

	return summary;
}

export async function fetchTasks(
	options: FetchTasksOptions = {},
): Promise<TaskListPage> {
	const searchParams = new URLSearchParams();
	for (const [key, value] of Object.entries(options.filters ?? {})) {
		if (value != null) searchParams.set(key, String(value));
	}

	if (options.kind) {
		searchParams.set("kind", options.kind);
	}
	if (options.status) {
		searchParams.set("status", options.status);
	}
	if (typeof options.submittedBy === "number") {
		searchParams.set("submitted_by", String(options.submittedBy));
	}

	searchParams.set("limit", String(options.limit ?? 20));
	searchParams.set("sort", options.sort ?? "created_at.desc,id.desc");
	searchParams.set("include_total", "false");

	if (options.cursor?.trim()) {
		searchParams.set("cursor", options.cursor.trim());
	}

	const response = await fetch(
		hubuumBffPath(`/api/v1/tasks?${searchParams.toString()}`),
		{
			credentials: "include",
		},
	);

	const payload =
		response.status === 204 ? [] : await response.json().catch(() => null);
	if (!response.ok) {
		throw new Error(getApiErrorMessage(payload, "Failed to load tasks."));
	}

	return {
		tasks: expectArrayPayload<TaskResponse>(payload, "tasks"),
		nextCursor: response.headers.get("x-next-cursor"),
	};
}

export async function createImportTask(
	payload: ImportRequest,
	idempotencyKey?: string,
): Promise<TaskResponse> {
	const idempotency = await acquireOperationIdempotencyKey(
		"import",
		payload,
		idempotencyKey,
	);
	const response = await postApiV1Imports(payload, {
		credentials: "include",
		headers: { "Idempotency-Key": idempotency.key },
	});

	if (response.status !== 202) {
		throw new Error(submissionError(response, "Failed to submit import."));
	}

	idempotency.complete();
	return response.data;
}

export async function fetchTask(
	taskId: number | string,
): Promise<TaskResponse> {
	if (typeof taskId === "string") {
		const identity = normalizeTaskIdentity(taskId);
		if (!identity) throw new Error("Invalid task UUID.");
		const { tasks } = await fetchTasks({
			filters: { task_identity: identity },
			limit: 1,
		});
		const [task] = tasks;
		if (tasks.length !== 1 || taskIdentity(task) !== identity) {
			throw new Error(
				"This task UUID is unavailable or inaccessible. The server may not support task discovery.",
			);
		}
		return task;
	}
	const response = await getApiV1TasksByTaskId(taskId, {
		credentials: "include",
	});

	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to load task state."),
		);
	}

	return response.data;
}

export function taskCancelReasonError(reason: string): string | null {
	if (!reason) return null;
	if (!reason.trim() || /\p{Cc}/u.test(reason)) {
		return "Enter a nonempty, single-line reason or leave it blank.";
	}
	if (new TextEncoder().encode(reason).length > 512) {
		return "The reason must be at most 512 UTF-8 bytes.";
	}
	return null;
}

export async function cancelTask(
	taskId: number,
	request: TaskCancelRequest = {},
	identity?: string,
): Promise<TaskResponse> {
	const invalidReason = taskCancelReasonError(request.reason ?? "");
	if (invalidReason) throw new Error(invalidReason);
	const response = await postApiV1TasksByTaskIdCancel(taskId, request, {
		headers: identity ? { [EXPECTED_TASK_HEADER]: identity } : undefined,
		credentials: "include",
	});
	if (response.status !== 200 && response.status !== 202) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to request task cancellation."),
		);
	}
	return response.data;
}

export function getImportUnattemptedCount(
	result: Pick<ImportTaskResultResponse, "outcome" | "details">,
): number | null {
	if (
		result.outcome !== "unattempted" ||
		!result.details ||
		typeof result.details !== "object" ||
		!("count" in result.details)
	)
		return null;
	const count = result.details.count;
	return typeof count === "number" && Number.isSafeInteger(count) && count >= 0
		? count
		: null;
}

type TaskPageOptions = {
	cursor?: string;
	limit: number;
};

export async function fetchTaskEvents(
	taskId: number,
	{ cursor, limit }: TaskPageOptions,
	identity?: string,
): Promise<CursorPage<TaskEventResponse>> {
	const response = await getApiV1TasksByTaskIdEvents(
		taskId,
		{ cursor, include_total: false, limit, sort: "id.desc" },
		{
			credentials: "include",
			headers: identity ? { [EXPECTED_TASK_HEADER]: identity } : undefined,
		},
	);
	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to load task events."),
		);
	}
	return {
		items: response.data,
		nextCursor: response.headers.get("x-next-cursor"),
	};
}

export async function fetchImportResults(
	taskId: number,
	{ cursor, limit }: TaskPageOptions,
	identity?: string,
): Promise<CursorPage<ImportTaskResultResponse>> {
	const response = await getApiV1ImportsByTaskIdResults(
		taskId,
		{ cursor, include_total: false, limit, sort: "id.desc" },
		{
			credentials: "include",
			headers: identity ? { [EXPECTED_TASK_HEADER]: identity } : undefined,
		},
	);
	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to load import results."),
		);
	}
	return {
		items: response.data,
		nextCursor: response.headers.get("x-next-cursor"),
	};
}

// One instance per observer. React Query may ask for the interval several
// times for a single update. Only completed reads advance the backoff.
export function createTaskPollInterval(random = Math.random) {
	let previous = "";
	let lastUpdate = -1;
	let delay = 2000;
	let interval = delay;
	return (state: {
		data?: TaskResponse;
		dataUpdateCount: number;
		status: string;
	}) => {
		const task = state.data;
		if (!task || state.status === "error" || isTerminalTaskStatus(task.status))
			return false;
		const progress = task.progress;
		const current = JSON.stringify([
			task.id,
			taskIdentity(task),
			task.status,
			task.cancel_requested_at,
			taskActivity(task)?.label,
			progress.processed_items,
			progress.total_items,
			progress.success_items,
			progress.failed_items,
		]);
		if (current !== previous || lastUpdate !== state.dataUpdateCount) {
			delay = current !== previous ? 2000 : Math.min(delay * 2, 10000);
			interval = Math.round(delay * (0.9 + 0.1 * random()));
			previous = current;
			lastUpdate = state.dataUpdateCount;
		}
		return interval;
	};
}

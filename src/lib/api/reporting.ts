import { fetchTask } from "@/lib/api/tasking";
import { submissionError } from "@/lib/api/workload";
import { getApiErrorMessage } from "@/lib/api/errors";
import {
	deleteApiV1ExportTemplatesByTemplateId,
	getApiV1ExportTemplates,
	getApiV1ExportTemplatesByTemplateId,
	getApiV1ExportTemplatesByTemplateIdHistory,
	getApiV1ExportsByTaskId,
	patchApiV1ExportTemplatesByTemplateId,
	postApiV1ExportTemplates,
	postApiV1ExportTemplatesByTemplateIdExports,
	postApiV1Exports,
} from "@/lib/api/generated/client";
import type {
	ExportContentType,
	ExportInclude,
	ExportIncludeRelatedDirection,
	ExportIncludeRelatedObject,
	ExportIncludeRelatedSort,
	ExportJsonResponse,
	ExportLimits,
	ExportMissingDataPolicy,
	ExportRelationContext,
	ExportRequest,
	ExportScopeKind,
	ExportTemplate,
	ExportTemplateKind,
	ExportTemplateRunRequest,
	GetApiV1ExportTemplatesParams,
	HistoryResponseExportTemplateHistory,
	NewExportTemplate,
	TaskResponse,
	UpdateExportTemplate,
} from "@/lib/api/generated/models";
import {
	frontendApiPath,
	hubuumBffPath,
	EXPECTED_TASK_HEADER,
} from "@/lib/api/frontend";
import { acquireOperationIdempotencyKey } from "@/lib/operation-idempotency";
import {
	parseReportResultStatusResponse,
	type ReportResultStatus,
} from "@/lib/report-result-status";

export type NewReportTemplate = NewExportTemplate;
export type ReportContentType = ExportContentType;
export type ReportInclude = ExportInclude;
export type ReportIncludeRelatedDirection = ExportIncludeRelatedDirection;
export type ReportIncludeRelatedObject = ExportIncludeRelatedObject;
export type ReportIncludeRelatedSort = ExportIncludeRelatedSort;
export type ReportJsonResponse = ExportJsonResponse;
export type ReportLimits = ExportLimits;
export type ReportMissingDataPolicy = ExportMissingDataPolicy;
export type ReportRelationContext = ExportRelationContext;
export type ReportRequest = ExportRequest;
export type ReportScopeKind = ExportScopeKind;
export type ReportTemplate = ExportTemplate;
export type ReportTemplateHistory = HistoryResponseExportTemplateHistory;
export type ReportTemplateKind = ExportTemplateKind;
export type ReportTemplateRunRequest = ExportTemplateRunRequest;
export type UpdateReportTemplate = UpdateExportTemplate;
export type { TaskResponse };

export type StoredReportContentType = Exclude<
	ReportContentType,
	"application/json"
>;

export type ReportExecutionResult = {
	contentType: ReportContentType;
	warningCount: number;
	truncated: boolean;
	json: ReportJsonResponse | null;
	text: string | null;
};

export type ReportTemplatePage = {
	items: ReportTemplate[];
	nextCursor: string | null;
};

async function parseBody(response: Response): Promise<unknown> {
	const contentType = response.headers.get("content-type") ?? "";

	if (contentType.includes("application/json")) {
		try {
			return await response.json();
		} catch {
			return null;
		}
	}

	const text = await response.text();
	return text || null;
}

function toReportContentType(value: string | null): ReportContentType {
	const normalized = value?.split(";")[0]?.trim().toLowerCase();
	if (
		normalized === "text/plain" ||
		normalized === "text/html" ||
		normalized === "text/csv" ||
		normalized === "application/json"
	) {
		return normalized;
	}

	return "application/json";
}

export async function listReportTemplates(
	cursor?: string | null,
): Promise<ReportTemplatePage> {
	const params: GetApiV1ExportTemplatesParams = {
		include_total: false,
		limit: 100,
		sort: "updated_at.desc",
	};

	if (cursor) {
		params.cursor = cursor;
	}

	const response = await getApiV1ExportTemplates(params, {
		credentials: "include",
	});

	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to load export templates."),
		);
	}

	return {
		items: response.data,
		nextCursor: response.headers.get("x-next-cursor"),
	};
}

export async function fetchReportResultStatuses(
	templates: readonly Pick<ReportTemplate, "id" | "updated_at">[],
): Promise<ReportResultStatus[]> {
	if (templates.length === 0) {
		return [];
	}

	const response = await fetch(frontendApiPath("/reports/latest"), {
		body: JSON.stringify({
			templates: templates.map((template) => ({
				revision: template.updated_at,
				templateId: template.id,
			})),
		}),
		credentials: "include",
		headers: { "Content-Type": "application/json" },
		method: "POST",
	});
	const payload = await response.json().catch(() => null);
	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(
				payload,
				"Failed to load latest report result status.",
			),
		);
	}

	const parsed = parseReportResultStatusResponse(payload);
	if (!parsed) {
		throw new Error("The frontend returned invalid report result status.");
	}
	return parsed;
}

export async function getReportTemplate(
	templateId: number,
): Promise<ReportTemplate> {
	const response = await getApiV1ExportTemplatesByTemplateId(templateId, {
		credentials: "include",
	});

	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to load export template."),
		);
	}

	return response.data;
}

export async function listReportTemplateHistory(
	templateId: number,
	cursor?: string,
): Promise<{ items: ReportTemplateHistory[]; nextCursor: string | null }> {
	const response = await getApiV1ExportTemplatesByTemplateIdHistory(
		templateId,
		{ cursor, include_total: false, limit: 50, sort: "-history_id" },
		{ credentials: "include" },
	);

	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to load template history."),
		);
	}

	return {
		items: response.data,
		nextCursor: response.headers.get("X-Next-Cursor"),
	};
}

export async function createReportTemplate(
	payload: NewReportTemplate,
): Promise<ReportTemplate> {
	const response = await postApiV1ExportTemplates(payload, {
		credentials: "include",
	});

	if (response.status !== 201) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to create export template."),
		);
	}

	return response.data;
}

export async function updateReportTemplate(
	templateId: number,
	payload: UpdateReportTemplate,
): Promise<ReportTemplate> {
	const response = await patchApiV1ExportTemplatesByTemplateId(
		templateId,
		payload,
		{
			credentials: "include",
		},
	);

	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to update export template."),
		);
	}

	return response.data;
}

export async function deleteReportTemplate(templateId: number): Promise<void> {
	const response = await deleteApiV1ExportTemplatesByTemplateId(templateId, {
		credentials: "include",
	});

	if (response.status !== 204) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to delete export template."),
		);
	}
}

export async function submitJsonReportTask(
	request: ReportRequest,
	idempotencyKey?: string,
): Promise<TaskResponse> {
	const idempotency = await acquireOperationIdempotencyKey(
		"export:json",
		request,
		idempotencyKey,
	);
	const response = await postApiV1Exports(request, {
		credentials: "include",
		headers: { "Idempotency-Key": idempotency.key },
	});

	if (response.status !== 202) {
		throw new Error(submissionError(response, "Failed to submit export."));
	}
	idempotency.complete();
	return response.data;
}

export async function runTemplateReport(
	templateId: number,
	overrides: ReportTemplateRunRequest,
	idempotencyKey?: string,
): Promise<TaskResponse> {
	const idempotency = await acquireOperationIdempotencyKey(
		`export:template:${templateId}`,
		overrides,
		idempotencyKey,
	);
	const response = await postApiV1ExportTemplatesByTemplateIdExports(
		templateId,
		overrides,
		{
			credentials: "include",
			headers: { "Idempotency-Key": idempotency.key },
		},
	);

	if (response.status !== 202) {
		throw new Error(
			submissionError(response, "Failed to run template export."),
		);
	}
	idempotency.complete();
	return response.data;
}

export async function fetchReportTask(
	taskId: number | string,
): Promise<TaskResponse> {
	if (typeof taskId === "string") {
		const task = await fetchTask(taskId);
		if (task.kind !== "export") throw new Error("This task is not an export.");
		return task;
	}
	const response = await getApiV1ExportsByTaskId(taskId, {
		credentials: "include",
	});

	if (response.status !== 200) {
		throw new Error(
			getApiErrorMessage(response.data, "Failed to load export task."),
		);
	}

	return response.data;
}

export const REPORT_PREVIEW_MAX_BYTES = 1024 * 1024;

async function readPreview(response: Response): Promise<string> {
	const tooLarge = new Error(
		"This result exceeds the 1 MiB preview limit. Download it to view the full output.",
	);
	if (
		Number(response.headers.get("content-length")) > REPORT_PREVIEW_MAX_BYTES
	) {
		await response.body?.cancel();
		throw tooLarge;
	}
	if (!response.body) throw new Error("Missing export output.");
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let bytes = 0;
	let text = "";
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) return text + decoder.decode();
			bytes += value.byteLength;
			if (bytes > REPORT_PREVIEW_MAX_BYTES) {
				await reader.cancel();
				throw tooLarge;
			}
			text += decoder.decode(value, { stream: true });
		}
	} finally {
		reader.releaseLock();
	}
}

export async function fetchReportOutput(
	taskId: number,
	preferredContentType?: ReportContentType | string | null,
	identity?: string,
	signal?: AbortSignal,
): Promise<ReportExecutionResult> {
	const headers = new Headers();
	if (identity) headers.set(EXPECTED_TASK_HEADER, identity);
	if (preferredContentType?.trim()) {
		headers.set("Accept", preferredContentType.trim());
	}

	const response = await fetch(
		hubuumBffPath(`/api/v1/exports/${taskId}/output`),
		{
			credentials: "include",
			signal,
			headers,
		},
	);

	const contentType = toReportContentType(response.headers.get("content-type"));
	const warningCount =
		Number.parseInt(
			response.headers.get("x-hubuum-export-warnings") ?? "0",
			10,
		) || 0;
	const truncated =
		response.headers.get("x-hubuum-export-truncated") === "true";

	if (response.status === 404) {
		throw new Error(
			"This export output is unavailable or inaccessible. Check your access and the task reference.",
		);
	}
	if (response.status === 410) {
		throw new Error(
			"This export output has expired. Re-run the export to generate it again.",
		);
	}

	if (!response.ok) {
		const payload = await parseBody(response);
		throw new Error(
			getApiErrorMessage(payload, "Failed to fetch export output."),
		);
	}

	const text = await readPreview(response);
	if (contentType === "application/json") {
		const payload = JSON.parse(text) as ReportJsonResponse;
		return {
			contentType,
			warningCount,
			truncated: payload.meta?.truncated ?? truncated,
			json: payload,
			text: JSON.stringify(payload, null, 2),
		};
	}

	return {
		contentType,
		warningCount,
		truncated,
		json: null,
		text,
	};
}

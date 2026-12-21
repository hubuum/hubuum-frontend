"use client";
import { formatTaskTimestamp, taskTimestamp } from "@/lib/task-time";

import { useQuery } from "@tanstack/react-query";
import { RecordFacts, useWorkbenchRows } from "@/components/workbench-panel";
import {
	fetchTaskEvents,
	getTaskProgressPercent,
	getTaskStatusTone,
	isTerminalTaskStatus,
	type TaskRecord,
} from "@/lib/api/tasking";
import {
	taskActivity,
	taskHref,
	taskIdentity,
	taskItemCount,
} from "@/lib/api/workload";
import { taskOutputHref } from "@/lib/task-metadata";

function TaskSnapshot({ task }: { task: TaskRecord }) {
	const events = useQuery({
		queryKey: [
			"task-events",
			task.id,
			taskIdentity(task),
			"inspector",
			isTerminalTaskStatus(task.status),
		],
		queryFn: () => fetchTaskEvents(task.id, { limit: 5 }, taskIdentity(task)),
		refetchInterval: (query) =>
			isTerminalTaskStatus(task.status) || query.state.status === "error"
				? false
				: 5000,
		retry: false,
	});
	const percent = getTaskProgressPercent(task);
	const output = taskOutputHref(task);
	const recent = events.data?.items ?? [];
	return (
		<div className="stack">
			<RecordFacts
				name={task.summary || task.kind.replaceAll("_", " ")}
				href={taskHref(task)}
				facts={{
					Status: (
						<span
							className={`status-pill status-pill--${getTaskStatusTone(task.status)}`}
						>
							{task.status.replaceAll("_", " ")}
						</span>
					),
					Kind: task.kind.replaceAll("_", " "),
					Created: formatTaskTimestamp(task.created_at),
					Processed: taskItemCount(task),
					Activity:
						taskActivity(task)?.label ?? task.status.replaceAll("_", " "),
					Succeeded: task.progress.success_items,
					Failed: task.progress.failed_items,
				}}
			>
				{output && (
					<a className="link-chip" href={output}>
						{task.kind === "backup" ? "Download backup" : "Open result"}
					</a>
				)}
			</RecordFacts>
			{percent !== undefined || !isTerminalTaskStatus(task.status) ? (
				<progress aria-label="Task progress" value={percent} max={100} />
			) : null}
			<h4>Latest events</h4>
			{events.isLoading && <p role="status">Loading events…</p>}
			{events.isError && <p role="alert">Could not load task events.</p>}
			{events.isSuccess && recent.length === 0 && (
				<p className="muted">No events recorded yet.</p>
			)}
			<ol className="workbench-timeline">
				{recent.map((event) => (
					<li key={event.id}>
						<strong>{event.event_type.replaceAll("_", " ")}</strong>
						<time dateTime={taskTimestamp(event.created_at)}>
							{formatTaskTimestamp(event.created_at)}
						</time>
						{event.message && <p>{event.message}</p>}
					</li>
				))}
			</ol>
		</div>
	);
}

export function useTaskInspector(tasks: readonly TaskRecord[]) {
	const rows = useWorkbenchRows(tasks, "Task");
	return { ...rows, panel: rows.panel((task) => <TaskSnapshot task={task} />) };
}

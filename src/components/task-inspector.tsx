"use client";

import { useQuery } from "@tanstack/react-query";
import { RecordFacts, useWorkbenchRows } from "@/components/workbench-panel";
import {
	fetchTaskEvents,
	getTaskProgressPercent,
	getTaskStatusTone,
	isTerminalTaskStatus,
	type TaskRecord,
} from "@/lib/api/tasking";
import { taskActivity, taskItemCount } from "@/lib/api/workload";
import { taskOutputHref } from "@/lib/task-metadata";

function TaskSnapshot({ task }: { task: TaskRecord }) {
	const events = useQuery({
		queryKey: ["task-events", task.id],
		queryFn: () => fetchTaskEvents(task.id),
		refetchInterval: isTerminalTaskStatus(task.status) ? false : 2500,
	});
	const percent = getTaskProgressPercent(task);
	const output = taskOutputHref(task);
	const recent = [...(events.data ?? [])]
		.sort((a, b) => b.id - a.id)
		.slice(0, 5);
	return (
		<div className="stack">
			<RecordFacts
				name={task.summary || task.kind.replaceAll("_", " ")}
				href={`/tasks/${task.id}`}
				facts={{
					Status: (
						<span
							className={`status-pill status-pill--${getTaskStatusTone(task.status)}`}
						>
							{task.status.replaceAll("_", " ")}
						</span>
					),
					Kind: task.kind.replaceAll("_", " "),
					Created: new Date(task.created_at).toLocaleString(),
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
			<progress
				aria-label="Task progress"
				value={
					task.progress.total_items || isTerminalTaskStatus(task.status)
						? percent
						: undefined
				}
				max={100}
			/>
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
						<time dateTime={event.created_at}>
							{new Date(event.created_at).toLocaleString()}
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

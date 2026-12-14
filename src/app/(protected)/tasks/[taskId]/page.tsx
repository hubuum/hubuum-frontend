import { TaskDetail } from "@/components/task-detail";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

type TaskPageProps = {
	params: Promise<{
		taskId: string;
	}>;
};

export default async function TaskPage({ params }: TaskPageProps) {
	await requireServerSession();

	const resolvedParams = await params;
	const taskId = parseRouteId(resolvedParams.taskId);

	if (taskId === null) {
		return (
			<div className="card error-banner">
				Task ID must be a positive integer.
			</div>
		);
	}

	return <TaskDetail taskId={taskId} />;
}

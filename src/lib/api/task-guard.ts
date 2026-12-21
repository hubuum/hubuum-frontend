import "server-only";
import { normalizeTaskIdentity } from "@/lib/task-discovery";

// Native links carry the precondition in their query. Do not let malformed
// or duplicate values turn a guarded operation into a numeric one.
export function expectedTaskIdentity(
	params: URLSearchParams,
	header?: string | null,
) {
	const values = params.getAll("expected_task_identity");
	if (header != null) values.push(header);
	if (values.length === 0) return undefined;
	return values.length === 1
		? (normalizeTaskIdentity(values[0]) ?? null)
		: null;
}

export async function supportsExpectedTask(
	response: Response,
): Promise<boolean> {
	if (response.status !== 200) {
		await response.body?.cancel();
		return false;
	}
	const data: unknown = await response.json().catch(() => null);
	return (
		!!data &&
		typeof data === "object" &&
		"task_identity_precondition" in data &&
		data.task_identity_precondition === "available"
	);
}

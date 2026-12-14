import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ObjectNameHistoryBrowser } from "@/components/object-name-history-browser";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

export default async function ObjectNameHistoryPage({
	params,
}: {
	params: Promise<{ classId: string }>;
}) {
	await requireServerSession();
	const classId = parseRouteId((await params).classId);
	if (classId === null) notFound();
	return (
		<Suspense fallback={<p role="status">Loading history…</p>}>
			<ObjectNameHistoryBrowser classId={classId} />
		</Suspense>
	);
}

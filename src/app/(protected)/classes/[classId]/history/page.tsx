import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ResourceHistoryBrowser } from "@/components/resource-history-browser";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

export default async function ClassHistoryPage({
	params,
}: {
	params: Promise<{ classId: string }>;
}) {
	await requireServerSession();
	const classId = parseRouteId((await params).classId);
	if (classId === null) notFound();
	return (
		<Suspense fallback={<p role="status">Loading history…</p>}>
			<ResourceHistoryBrowser
				key={classId}
				scope={{ type: "class", classId }}
			/>
		</Suspense>
	);
}

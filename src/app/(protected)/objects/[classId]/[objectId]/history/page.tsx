import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ResourceHistoryBrowser } from "@/components/resource-history-browser";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

export default async function ObjectHistoryPage({
	params,
}: {
	params: Promise<{ classId: string; objectId: string }>;
}) {
	await requireServerSession();
	const ids = await params;
	const classId = parseRouteId(ids.classId);
	const objectId = parseRouteId(ids.objectId);
	if (classId === null || objectId === null) notFound();
	return (
		<Suspense fallback={<p role="status">Loading history…</p>}>
			<ResourceHistoryBrowser
				key={`${classId}:${objectId}`}
				scope={{ type: "object", classId, objectId }}
			/>
		</Suspense>
	);
}

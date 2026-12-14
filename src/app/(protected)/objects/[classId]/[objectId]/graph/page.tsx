import { notFound } from "next/navigation";
import { NeighborhoodGraph } from "@/components/neighborhood-graph";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

export default async function ObjectGraphPage({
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
		<NeighborhoodGraph
			key={`${classId}:${objectId}`}
			scope={{ type: "object", classId, objectId }}
		/>
	);
}

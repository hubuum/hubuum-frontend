import { notFound } from "next/navigation";
import { NeighborhoodGraph } from "@/components/neighborhood-graph";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

export default async function ClassGraphPage({
	params,
}: {
	params: Promise<{ classId: string }>;
}) {
	await requireServerSession();
	const classId = parseRouteId((await params).classId);
	if (classId === null) notFound();
	return <NeighborhoodGraph key={classId} scope={{ type: "class", classId }} />;
}

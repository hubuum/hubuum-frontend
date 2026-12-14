import { notFound } from "next/navigation";

import { ClassDetail } from "@/components/class-detail";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

type ClassDetailPageProps = {
	params: Promise<{
		classId: string;
	}>;
};

export default async function ClassDetailPage({
	params,
}: ClassDetailPageProps) {
	await requireServerSession();
	const { classId } = await params;
	const parsedClassId = parseRouteId(classId);

	if (parsedClassId === null) {
		notFound();
	}

	return (
		<section className="stack">
			<ClassDetail classId={parsedClassId} />
		</section>
	);
}

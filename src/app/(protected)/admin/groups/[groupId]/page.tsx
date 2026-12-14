import { notFound } from "next/navigation";

import { AdminGroupDetail } from "@/components/admin-group-detail";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

type AdminGroupDetailPageProps = {
	params: Promise<{
		groupId: string;
	}>;
};

export default async function AdminGroupDetailPage({
	params,
}: AdminGroupDetailPageProps) {
	await requireServerSession();
	const { groupId } = await params;
	const parsedGroupId = parseRouteId(groupId);

	if (parsedGroupId === null) {
		notFound();
	}

	return (
		<section className="stack">
			<AdminGroupDetail groupId={parsedGroupId} />
		</section>
	);
}

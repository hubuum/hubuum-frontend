import { notFound } from "next/navigation";

import { AdminUserDetail } from "@/components/admin-user-detail";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

type AdminUserDetailPageProps = {
	params: Promise<{
		userId: string;
	}>;
};

export default async function AdminUserDetailPage({
	params,
}: AdminUserDetailPageProps) {
	await requireServerSession();
	const { userId } = await params;
	const parsedUserId = parseRouteId(userId);

	if (parsedUserId === null) {
		notFound();
	}

	return (
		<section className="stack">
			<AdminUserDetail userId={parsedUserId} />
		</section>
	);
}

import { notFound } from "next/navigation";

import { ServiceAccountDetail } from "@/components/service-account-detail";
import { requireServerSession } from "@/lib/auth/guards";
import { parseRouteId } from "@/lib/number-input";

type PageProps = {
	params: Promise<{ serviceAccountId: string }>;
};

export default async function AccountServiceAccountDetailPage({
	params,
}: PageProps) {
	await requireServerSession();
	const { serviceAccountId } = await params;
	const parsed = parseRouteId(serviceAccountId);

	if (parsed === null) {
		notFound();
	}

	return (
		<section className="stack">
			<ServiceAccountDetail
				backHref="/account/service-accounts"
				serviceAccountId={parsed}
			/>
		</section>
	);
}

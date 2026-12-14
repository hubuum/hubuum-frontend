import { sessionCredential } from "@/lib/backend-target";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { CollectionDetail } from "@/components/collection-detail";
import { hasAdminAccess } from "@/lib/auth/admin";
import { requireServerSession } from "@/lib/auth/guards";
import {
	CORRELATION_ID_HEADER,
	normalizeCorrelationId,
} from "@/lib/correlation";
import { parseRouteId } from "@/lib/number-input";

type CollectionDetailPageProps = {
	params: Promise<{
		collectionId: string;
	}>;
};

export default async function CollectionDetailPage({
	params,
}: CollectionDetailPageProps) {
	const requestHeaders = await headers();
	const correlationId =
		normalizeCorrelationId(requestHeaders.get(CORRELATION_ID_HEADER)) ??
		undefined;
	const session = await requireServerSession();
	const { collectionId } = await params;
	const parsedCollectionId = parseRouteId(collectionId);

	if (parsedCollectionId === null) {
		notFound();
	}

	const canAdminister = await hasAdminAccess(
		sessionCredential(session),
		correlationId,
	);

	return (
		<section className="stack">
			<CollectionDetail
				canAdminister={canAdminister}
				collectionId={parsedCollectionId}
				currentUsername={session.username ?? null}
			/>
		</section>
	);
}

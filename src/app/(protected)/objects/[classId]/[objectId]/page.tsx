import { sessionCredential } from "@/lib/backend-target";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { ObjectDetail } from "@/components/object-detail";
import { hasAdminAccess } from "@/lib/auth/admin";
import { requireServerSession } from "@/lib/auth/guards";
import {
	CORRELATION_ID_HEADER,
	normalizeCorrelationId,
} from "@/lib/correlation";
import { parseRouteId } from "@/lib/number-input";

type ObjectDetailPageProps = {
	params: Promise<{
		classId: string;
		objectId: string;
	}>;
};

export default async function ObjectDetailPage({
	params,
}: ObjectDetailPageProps) {
	const requestHeaders = await headers();
	const correlationId =
		normalizeCorrelationId(requestHeaders.get(CORRELATION_ID_HEADER)) ??
		undefined;
	const session = await requireServerSession();
	const canEditAnything = await hasAdminAccess(
		sessionCredential(session),
		correlationId,
	);
	const { classId, objectId } = await params;
	const parsedClassId = parseRouteId(classId);
	const parsedObjectId = parseRouteId(objectId);

	if (parsedClassId === null || parsedObjectId === null) {
		notFound();
	}

	return (
		<section className="stack">
			<ObjectDetail
				classId={parsedClassId}
				objectId={parsedObjectId}
				currentUsername={session.username ?? null}
				canEditAnything={canEditAnything}
			/>
		</section>
	);
}

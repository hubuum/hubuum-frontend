import type { NextRequest } from "next/server";
import { proxyClassRequest } from "@/lib/api/class-proxy";

type RouteContext = {
	params: Promise<{ classId: string; objectId: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
	const { classId, objectId } = await context.params;
	return proxyClassRequest(request, {
		kind: "object-relations",
		classId,
		objectId,
	});
}

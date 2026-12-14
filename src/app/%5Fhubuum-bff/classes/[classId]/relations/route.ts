import type { NextRequest } from "next/server";
import { proxyClassRequest } from "@/lib/api/class-proxy";

type RouteContext = {
	params: Promise<{ classId: string }>;
};

async function handle(request: NextRequest, context: RouteContext) {
	const { classId } = await context.params;
	return proxyClassRequest(request, { kind: "relations", classId });
}

export { handle as GET, handle as POST };

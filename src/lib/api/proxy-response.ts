import "server-only";

import { NextResponse } from "next/server";
import { getProxyResponseBody } from "@/lib/api/proxy-bodies";
import { copyPaginationHeaders } from "@/lib/api/proxy-pagination-headers";
import { copySafeUpstreamResponseHeaders } from "@/lib/api/proxy-response-headers";
import { CORRELATION_ID_HEADER } from "@/lib/correlation";
import { protectPrivateResponse } from "@/lib/security-policy";

export function privateProxyResponse(
	upstream: Response,
	correlationId: string,
	options: { schemaRepairReport?: boolean } = {},
) {
	const { status } = upstream;
	const body = getProxyResponseBody(status, upstream.body);
	const response = new NextResponse(body, { status });
	const contentType = upstream.headers.get("content-type");
	if (body && contentType) response.headers.set("content-type", contentType);
	copyPaginationHeaders(upstream.headers, response.headers);
	copySafeUpstreamResponseHeaders(upstream.headers, response.headers);
	protectPrivateResponse(response.headers, options);
	response.headers.set(CORRELATION_ID_HEADER, correlationId);
	return response;
}

import "server-only";

import {
	attachmentName,
	type ArtifactRoute,
	verifiedArtifact,
} from "@/lib/api/artifact-response";
import { NextResponse } from "next/server";
import { getProxyResponseBody } from "@/lib/api/proxy-bodies";
import { copyPaginationHeaders } from "@/lib/api/proxy-pagination-headers";
import { copySafeUpstreamResponseHeaders } from "@/lib/api/proxy-response-headers";
import { CORRELATION_ID_HEADER } from "@/lib/correlation";
import { protectPrivateResponse } from "@/lib/security-policy";

export function privateProxyResponse(
	upstream: Response,
	correlationId: string,
	options: {
		schemaRepairReport?: boolean;
		artifact?: ArtifactRoute | null;
		attachment?: boolean;
	} = {},
) {
	const { status } = upstream;
	const artifact = upstream.ok ? options.artifact : null;
	let body = getProxyResponseBody(status, upstream.body);
	if (artifact) {
		try {
			body = verifiedArtifact(upstream, artifact);
		} catch {
			void upstream.body?.cancel().catch(() => {});
			const failure = NextResponse.json(
				{ message: "Invalid download metadata." },
				{ status: 502 },
			);
			protectPrivateResponse(failure.headers);
			failure.headers.set(CORRELATION_ID_HEADER, correlationId);
			return failure;
		}
	}
	const response = new NextResponse(body, { status });
	const contentType = upstream.headers.get("content-type");
	if (body && contentType) response.headers.set("content-type", contentType);
	copyPaginationHeaders(upstream.headers, response.headers);
	copySafeUpstreamResponseHeaders(upstream.headers, response.headers);
	if (artifact) {
		const length = upstream.headers.get("content-length");
		if (length !== null) response.headers.set("content-length", length);
		if (options.attachment)
			response.headers.set(
				"content-disposition",
				`attachment; filename="${attachmentName(artifact, contentType)}"`,
			);
	} else if (options.artifact) {
		response.headers.delete("content-disposition");
	}
	protectPrivateResponse(response.headers, options);
	response.headers.set(CORRELATION_ID_HEADER, correlationId);
	return response;
}

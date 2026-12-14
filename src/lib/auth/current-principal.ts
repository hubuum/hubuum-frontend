import "server-only";

import type { BackendCredential } from "@/lib/backend-target";

import { backendFetchRaw } from "@/lib/api/backend";

export async function getCurrentPrincipalId(
	token: BackendCredential,
	correlationId?: string,
): Promise<number | null> {
	const response = await backendFetchRaw("/api/v1/iam/me", {
		correlationId,
		method: "GET",
		token,
	});
	if (response.status !== 200) {
		void response.body?.cancel().catch(() => {});
		// Only an explicit credential rejection should invalidate a session.
		if (response.status === 401) return null;
		throw new Error("Current principal lookup unavailable.");
	}

	const payload = (await response.json().catch(() => null)) as {
		principal?: { principal_id?: unknown };
	} | null;
	const principalId = payload?.principal?.principal_id;
	if (
		typeof principalId !== "number" ||
		!Number.isSafeInteger(principalId) ||
		principalId < 1
	)
		throw new Error("Invalid current principal response.");
	return principalId;
}

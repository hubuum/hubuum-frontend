const LOCAL_ORIGIN = "https://hubuum.invalid";

export function normalizeReturnPath(
	value: string | null | undefined,
	fallback = "/app",
): string {
	const candidate = value?.trim();
	if (!candidate?.startsWith("/") || candidate.startsWith("//")) {
		return fallback;
	}

	try {
		const parsed = new URL(candidate, LOCAL_ORIGIN);
		// Dot segment removal can produce a network-path reference when the
		// resulting pathname is used as a Location header or navigation target.
		if (parsed.origin !== LOCAL_ORIGIN || parsed.pathname.startsWith("//")) {
			return fallback;
		}

		return `${parsed.pathname}${parsed.search}${parsed.hash}`;
	} catch {
		return fallback;
	}
}

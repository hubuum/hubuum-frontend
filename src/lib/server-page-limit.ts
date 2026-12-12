export const MAX_PAGE_LIMIT_SENTINEL = 2_147_483_647;
export const V0_0_2_PAGE_LIMIT_FALLBACK = 250;

export function resolveServerPageLimit(
	requestedLimit: number,
	advertisedLimit?: number | null,
): number {
	if (requestedLimit !== MAX_PAGE_LIMIT_SENTINEL) return requestedLimit;
	if (
		advertisedLimit !== null &&
		advertisedLimit !== undefined &&
		Number.isInteger(advertisedLimit) &&
		advertisedLimit > 0
	) {
		return advertisedLimit;
	}
	return V0_0_2_PAGE_LIMIT_FALLBACK;
}

export function objectPageSizes(requested: number, advertised?: number | null) {
	const maximum = resolveServerPageLimit(MAX_PAGE_LIMIT_SENTINEL, advertised);
	// Keep custom limits from shared URLs. MAX replaces the largest choice.
	const sizes = [...new Set([25, 50, 100, 250, requested])]
		.filter((size) => size < maximum)
		.sort((a, b) => a - b);
	const value = requested >= maximum ? MAX_PAGE_LIMIT_SENTINEL : requested;
	return { sizes, maximum, value, limit: Math.min(requested, maximum) };
}

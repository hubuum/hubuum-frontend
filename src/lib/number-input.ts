export function parsePositiveInteger(value: string): number | null {
	return parseRouteId(value.trim());
}

export function parseRouteId(value: string): number | null {
	if (!/^[1-9]\d*$/.test(value)) {
		return null;
	}

	const parsed = Number(value);
	return Number.isSafeInteger(parsed) ? parsed : null;
}

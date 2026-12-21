// Older servers serialize UTC task timestamps without an offset.
export function taskTimestamp(value: string): string {
	return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?$/.test(value)
		? `${value}Z`
		: value;
}

export function taskTimeMs(value: string): number {
	return Date.parse(taskTimestamp(value));
}

const formatter = new Intl.DateTimeFormat(undefined, {
	dateStyle: "medium",
	timeStyle: "short",
});

export function formatTaskTimestamp(
	value: string | null | undefined,
	fallback = "n/a",
): string {
	if (!value) return fallback;
	const timestamp = taskTimeMs(value);
	return Number.isNaN(timestamp) ? value : formatter.format(timestamp);
}

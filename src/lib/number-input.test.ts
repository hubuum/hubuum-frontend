import { describe, expect, it } from "vitest";
import { parsePositiveInteger, parseRouteId } from "@/lib/number-input";

describe("numeric route parameters", () => {
	it("trims user input only for form fields", () => {
		expect(parsePositiveInteger(" 42 ")).toBe(42);
		expect(parseRouteId("42")).toBe(42);
		expect(parseRouteId(" 42 ")).toBeNull();
	});

	it.each(["", "0", "-1", "1.5", "2x", "1e2", "0x10", "9007199254740993"])(
		"rejects invalid or imprecise IDs (%s)",
		(value) => expect(parseRouteId(value)).toBeNull(),
	);
});

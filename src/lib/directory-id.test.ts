import { describe, expect, it } from "vitest";
import { directoryItemDetail, parseDirectoryId } from "@/lib/directory-id";

describe("directory fields", () => {
	it("requires a selection for names and accepts only positive 32-bit IDs", () => {
		expect(parseDirectoryId(" 1 ")).toBe("1");
		expect(parseDirectoryId("002")).toBe("2");
		expect(parseDirectoryId("2147483647")).toBe("2147483647");
		for (const input of [
			"",
			"0",
			"-1",
			"1.5",
			"1e3",
			"2147483648",
			"uio/42",
			"alex",
		]) {
			expect(parseDirectoryId(input)).toBe("");
		}
	});

	it("distinguishes identically named resources with their parent, collection or class", () => {
		const row = { id: 3, name: "Home" };
		expect(directoryItemDetail({ ...row, parent_collection_id: null })).toBe(
			"Root collection",
		);
		expect(directoryItemDetail({ ...row, parent_collection_id: 1 })).toBe(
			"Parent collection #1",
		);
		expect(
			directoryItemDetail({
				...row,
				collection: { id: 1, name: "Ops" },
				description: " Servers ",
			}),
		).toBe("Collection Ops (#1) · Servers");
		expect(directoryItemDetail({ ...row, hubuum_class_id: 2 })).toBe(
			"Class #2",
		);
	});
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
	normalizeBackendOrigin,
	SUPPORTED_SERVER_VERSION,
	verifyBackendInstallation,
} from "@/lib/backend-setup";

const document = JSON.parse(
	readFileSync(new URL("../../openapi.json", import.meta.url), "utf8"),
);
const config = {
	authentication: {
		session_access_seconds: 300,
		session_idle_seconds: 3600,
		session_absolute_seconds: 28800,
	},
	pagination: { default_page_limit: 50, max_page_limit: 250 },
};

describe("backend setup discovery", () => {
	it.each([
		["https://hubuum.example.com/", "https://hubuum.example.com"],
		[" http://hubuum:8080 ", "http://hubuum:8080"],
		["http://[::1]:8080", "http://[::1]:8080"],
	])("normalizes a deployment origin: %s", (input, expected) => {
		expect(normalizeBackendOrigin(input)).toBe(expected);
	});
	it.each([
		"",
		"hubuum.example.com",
		"ftp://hubuum",
		"file:///tmp/server",
		"https://user:secret@hubuum",
		"https://hubuum/api/v1",
		"https://hubuum?secret=value",
		"https://hubuum/#token",
	])("rejects non-origin URLs: %s", (input) => {
		expect(() => normalizeBackendOrigin(input)).toThrow();
	});
	it("recognizes the bundled contract and keeps the supported release aligned", () => {
		expect(document.info.version).toBe(SUPPORTED_SERVER_VERSION);
		expect(verifyBackendInstallation(document, config)).toEqual({
			version: SUPPORTED_SERVER_VERSION,
			compatibility: "supported",
			warnings: [],
		});
	});
	it.each(["v0.0.25", "0.0.25+build.123"])(
		"accepts release labels and build metadata: %s",
		(version) => {
			expect(
				verifyBackendInstallation(
					{ ...document, info: { ...document.info, version } },
					config,
				),
			).toEqual({ version, compatibility: "supported", warnings: [] });
		},
	);
	it.each([
		"0.0.22",
		"0.0.21",
		"0.0.23",
		"1.0.0",
		"0.0.25-rc.1",
		"v0.0.25-5-gabcdef",
		"main",
		"0.0.25-dirty",
	])(
		"warns about unverified versions without claiming incompatibility: %s",
		(version) => {
			expect(
				verifyBackendInstallation(
					{ ...document, info: { ...document.info, version } },
					config,
				),
			).toMatchObject({
				version,
				compatibility: "unverified",
				warnings: [expect.stringContaining("has not been verified")],
			});
		},
	);
	it.each([
		null,
		{},
		{ ...document, info: { ...document.info, title: "Another API" } },
	])("rejects unrelated or incomplete installations", (candidate) => {
		expect(() => verifyBackendInstallation(candidate, config)).toThrow(
			"Hubuum API",
		);
	});
	it.each([null, {}, { ...config, pagination: {} }])(
		"warns when optional public configuration cannot be validated",
		(candidate) => {
			expect(verifyBackendInstallation(document, candidate)).toMatchObject({
				compatibility: "unverified",
				warnings: [expect.stringContaining("public configuration")],
			});
		},
	);
	it.each([undefined, "", null, 22])(
		"permits an unknown reported version with a warning",
		(version) => {
			expect(
				verifyBackendInstallation(
					{ ...document, info: { ...document.info, version } },
					config,
				),
			).toMatchObject({
				version: null,
				compatibility: "unverified",
				warnings: [expect.stringContaining("did not report")],
			});
		},
	);
	it.each(["0.0.19", "v0.0.18", "0.0.19-patched"])(
		"explains known stock-version failures while allowing a patched build: %s",
		(version) => {
			expect(
				verifyBackendInstallation(
					{ ...document, info: { ...document.info, version } },
					config,
				),
			).toMatchObject({
				compatibility: "incompatible",
				warnings: expect.arrayContaining([
					expect.stringContaining("backported"),
				]),
			});
		},
	);
	it("flags missing required operations even on the tested release", () => {
		expect(
			verifyBackendInstallation({ ...document, paths: {} }, config),
		).toMatchObject({
			compatibility: "incompatible",
			warnings: [expect.stringContaining("missing required")],
		});
	});
});

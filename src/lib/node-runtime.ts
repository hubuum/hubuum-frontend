import "server-only";

import satisfies from "semver/functions/satisfies";

import { engines } from "../../package.json";

export function requireSupportedNode(version: string = process.versions.node) {
	if (satisfies(version, engines.node)) return;

	// Next.js can keep listening after an instrumentation hook throws.
	console.error(
		`Unsupported Node.js ${version}. Hubuum requires ${engines.node}. Upgrade Node.js and restart the frontend.`,
	);
	process.exit(1);
}

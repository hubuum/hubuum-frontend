import "server-only";
import { createHash } from "node:crypto";

export function artifactRoute(path: string) {
	const match = /^\/api\/v1\/(backups|exports)\/([1-9]\d*)\/output\/?$/.exec(
		path,
	);
	if (!match) return null;
	return { backup: match[1] === "backups", id: match[2] };
}

export type ArtifactRoute = NonNullable<ReturnType<typeof artifactRoute>>;

function invalid(): never {
	throw new Error("Incomplete or corrupt artifact response.");
}

function expectedDigest(headers: Headers, backup: boolean) {
	const values = new Set<string>();
	for (const [name, pattern] of [
		["content-digest", /^sha-256=:([A-Za-z0-9+/]{43}=):$/],
		["digest", /^sha-256=([A-Za-z0-9+/]{43}=)$/],
	] as const) {
		const value = headers.get(name);
		if (value === null) continue;
		const encoded = pattern.exec(value)?.[1];
		if (!encoded) invalid();
		const bytes = Buffer.from(encoded, "base64");
		if (bytes.toString("base64") !== encoded) invalid();
		values.add(bytes.toString("hex"));
	}
	const hex = headers.get("x-hubuum-backup-sha256");
	if (hex !== null) {
		if (!/^[0-9a-f]{64}$/i.test(hex)) invalid();
		values.add(hex.toLowerCase());
	}
	if (values.size > 1 || (backup && !values.size)) invalid();
	return values.values().next().value;
}

// Keep the final chunk until EOF. Otherwise a browser can see Content-Length
// bytes and save a corrupt file before the late digest error reaches it.
export function verifiedArtifact(upstream: Response, route: ArtifactRoute) {
	const { headers, body } = upstream;
	const encoding = headers.get("content-encoding");
	if (
		!body ||
		upstream.status !== 200 ||
		headers.has("content-range") ||
		(encoding !== null && encoding.toLowerCase() !== "identity")
	)
		invalid();
	const rawLength = headers.get("content-length");
	if (
		rawLength !== null &&
		(!/^\d+$/.test(rawLength) || !Number.isSafeInteger(Number(rawLength)))
	)
		invalid();
	const length = rawLength === null ? null : Number(rawLength);
	const expected = expectedDigest(headers, route.backup);
	if (
		length === 0 &&
		expected &&
		expected !== createHash("sha256").digest("hex")
	)
		invalid();
	const hash = expected ? createHash("sha256") : null;
	let received = 0;
	let pending: Uint8Array | undefined;
	return body.pipeThrough(
		new TransformStream<Uint8Array, Uint8Array>({
			transform(bytes, controller) {
				if (!bytes.byteLength) return;
				received += bytes.byteLength;
				if (length !== null && received > length) invalid();
				hash?.update(bytes);
				if (pending) controller.enqueue(pending);
				pending = bytes;
			},
			flush(controller) {
				if (length !== null && received !== length) invalid();
				if (hash && hash.digest("hex") !== expected) invalid();
				if (pending) controller.enqueue(pending);
			},
		}),
	);
}

export function attachmentName(route: ArtifactRoute, type: string | null) {
	if (route.backup) return `hubuum-backup-${route.id}.json`;
	const mime = type?.split(";")[0].trim().toLowerCase();
	const extension =
		mime === "application/json"
			? "json"
			: mime === "text/csv"
				? "csv"
				: mime === "text/html"
					? "html"
					: "txt";
	return `export-${route.id}.${extension}`;
}

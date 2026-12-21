import { normalizeIdempotencyKey } from "@/lib/idempotency-key";

const STORAGE_KEY = "hubuum.operation-idempotency.v1";
const textEncoder = new TextEncoder();

type StorageLike = Pick<Storage, "getItem" | "setItem">;

type StoredEntry = {
	createdAt: number;
	key: string;
};

type StoredState = Record<string, StoredEntry>;

type OperationIdempotencyManagerOptions = {
	hash?: (value: string) => Promise<string>;
	now?: () => number;
	randomUUID?: () => string;
	owner?: { backendRevision: string; principalId: number };
	decide?: (
		previousAttempt: number | null,
	) => Promise<"retry" | "new" | "cancel">;
	storage?: StorageLike | null | (() => StorageLike | null);
};

export type OperationIdempotencyLease = {
	key: string;
	complete: () => void;
};

function canonicalizeJsonValue(
	value: unknown,
	seen: Set<object>,
): unknown {
	if (value === null) {
		return null;
	}

	if (typeof value === "string" || typeof value === "boolean") {
		return value;
	}

	if (typeof value === "number") {
		return Number.isFinite(value) ? value : null;
	}

	if (typeof value === "bigint") {
		throw new TypeError("Operation payloads cannot contain bigint values.");
	}

	if (
		typeof value === "undefined" ||
		typeof value === "function" ||
		typeof value === "symbol"
	) {
		return undefined;
	}

	if (seen.has(value)) {
		throw new TypeError("Operation payloads cannot contain circular references.");
	}

	seen.add(value);
	try {
		const toJson = (value as { toJSON?: unknown }).toJSON;
		if (typeof toJson === "function") {
			return canonicalizeJsonValue(
				(toJson as () => unknown).call(value),
				seen,
			);
		}

		if (Array.isArray(value)) {
			return value.map(
				(item) => canonicalizeJsonValue(item, seen) ?? null,
			);
		}

		const record = value as Record<string, unknown>;
		const normalized: Record<string, unknown> = Object.create(null);
		for (const key of Object.keys(record).sort()) {
			const item = canonicalizeJsonValue(record[key], seen);
			if (item !== undefined) {
				normalized[key] = item;
			}
		}
		return normalized;
	} finally {
		seen.delete(value);
	}
}

export function canonicalizeOperationPayload(value: unknown): string {
	return JSON.stringify(canonicalizeJsonValue(value, new Set()) ?? null);
}

async function sha256(value: string): Promise<string> {
	if (!globalThis.crypto?.subtle) {
		throw new Error("Web Crypto is required to protect retry-safe operations.");
	}

	const digest = await globalThis.crypto.subtle.digest(
		"SHA-256",
		textEncoder.encode(value),
	);
	return Array.from(new Uint8Array(digest), (byte) =>
		byte.toString(16).padStart(2, "0"),
	).join("");
}

function defaultRandomUUID(): string {
	if (globalThis.crypto?.randomUUID) {
		return globalThis.crypto.randomUUID();
	}

	if (!globalThis.crypto?.getRandomValues) {
		throw new Error("Secure randomness is required for idempotency keys.");
	}

	const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
	bytes[6] = (bytes[6] & 0x0f) | 0x40;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
	return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

function browserSessionStorage(): StorageLike | null {
	if (typeof window === "undefined") {
		return null;
	}

	try {
		return window.sessionStorage;
	} catch {
		return null;
	}
}

function parseState(raw: string | null): StoredState {
	if (raw === null) return {};
	const parsed: unknown = JSON.parse(raw);
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error("Invalid saved submission keys.");
	}
	const state: StoredState = Object.create(null);
	for (const [fingerprint, entry] of Object.entries(parsed)) {
		if (
			!entry ||
			typeof entry !== "object" ||
			!Number.isFinite(entry.createdAt) ||
			typeof entry.key !== "string" ||
			!normalizeIdempotencyKey(entry.key)
		) {
			throw new Error("Invalid saved submission key.");
		}
		state[fingerprint] = { createdAt: entry.createdAt, key: entry.key };
	}
	return state;
}

function operationKeyPrefix(scope: string): string {
	const slug = scope
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "")
		.slice(0, 48);
	return slug || "operation";
}

export function createOperationIdempotencyManager(
	options: OperationIdempotencyManagerOptions = {},
) {
	const hash = options.hash ?? sha256;
	const now = options.now ?? Date.now;
	const randomUUID = options.randomUUID ?? defaultRandomUUID;
	const storageKey = options.owner
		? `hubuum.operation-idempotency.v2:${options.owner.backendRevision}:${options.owner.principalId}`
		: STORAGE_KEY;
	let memoryState: StoredState = {};
	let storageUnavailable = false;

	function resolveStorage(): StorageLike | null {
		if (storageUnavailable) {
			return null;
		}
		if (typeof options.storage === "function") {
			return options.storage();
		}
		if (options.storage !== undefined) {
			return options.storage;
		}
		return browserSessionStorage();
	}

	function loadState(): StoredState {
		const storage = resolveStorage();
		let state = memoryState;
		if (storage) {
			try {
				state = {
					...state,
					...parseState(storage.getItem(storageKey)),
				};
			} catch {
				storageUnavailable = true;
				// Fall back to the process-local state when storage is unavailable.
			}
		}
		memoryState = state;
		return { ...memoryState };
	}

	function saveState(state: StoredState): void {
		memoryState = state;
		const storage = resolveStorage();
		if (!storage) {
			return;
		}
		try {
			storage.setItem(storageKey, JSON.stringify(memoryState));
		} catch {
			storageUnavailable = true;
			// The in-memory state still protects retries in this page process.
		}
	}

	async function acquire(
		scope: string,
		payload: unknown,
		requestedKey?: string | null,
	): Promise<OperationIdempotencyLease> {
		const normalizedScope = scope.trim();
		if (!normalizedScope) {
			throw new Error("An operation idempotency scope is required.");
		}

		const fingerprint = await hash(
			`${normalizedScope}\n${canonicalizeOperationPayload(payload)}`,
		);
		let state = loadState();
		const previous = state[fingerprint];
		// Local time and cache pressure say nothing about server receipt
		// retirement. Keep unresolved keys until success or explicit replacement.
		let uncertain = false;
		if (!previous && options.decide) {
			const storage = resolveStorage();
			try {
				// An older, unscoped key cannot be safely attributed to this account.
				uncertain =
					!storage ||
					(storageKey !== STORAGE_KEY &&
						!!parseState(storage.getItem(STORAGE_KEY))[fingerprint]);
			} catch {
				uncertain = true;
			}
		}
		let retry = !!previous;
		if ((previous || uncertain) && options.decide) {
			const choice = await options.decide(previous?.createdAt ?? null);
			if (choice === "cancel" || (choice === "retry" && !previous))
				throw new Error("Submission cancelled. No request was sent.");
			state = loadState();
			if (state[fingerprint]?.key !== previous?.key)
				throw new Error(
					"The previous submission changed. Check your tasks before continuing.",
				);
			retry = choice === "retry";
		}
		const requested = normalizeIdempotencyKey(requestedKey);
		const key = retry
			? previous.key
			: ((requested !== previous?.key ? requested : undefined) ??
				normalizeIdempotencyKey(
					`hubuum-${operationKeyPrefix(normalizedScope)}-${randomUUID()}`,
				));
		if (!key) throw new Error("Could not create an idempotency key.");

		if (!retry) {
			state[fingerprint] = { createdAt: now(), key };
			saveState(state);
		}

		let completed = false;
		return {
			key,
			complete: () => {
				if (completed) {
					return;
				}
				completed = true;
				const current = loadState();
				if (current[fingerprint]?.key === key) {
					delete current[fingerprint];
					saveState(current);
				}
			},
		};
	}

	return { acquire };
}

let browserOperationIdempotencyManager: ReturnType<
	typeof createOperationIdempotencyManager
> | null = null;

export function bindOperationIdempotency(
	backendRevision: string | undefined,
	principalId: number | null,
	decide: NonNullable<OperationIdempotencyManagerOptions["decide"]>,
) {
	const manager = createOperationIdempotencyManager({
		...(backendRevision && principalId !== null
			? { owner: { backendRevision, principalId } }
			: { storage: null }),
		decide,
	});
	browserOperationIdempotencyManager = manager;
	return () => {
		if (browserOperationIdempotencyManager === manager)
			browserOperationIdempotencyManager = null;
	};
}

export async function acquireOperationIdempotencyKey(
	scope: string,
	payload: unknown,
	requestedKey?: string | null,
): Promise<OperationIdempotencyLease> {
	if (typeof window === "undefined")
		return createOperationIdempotencyManager({ storage: null }).acquire(
			scope,
			payload,
			requestedKey,
		);
	const manager = browserOperationIdempotencyManager;
	if (!manager)
		throw new Error(
			"Reload the workspace to verify your account before submitting.",
		);
	const lease = await manager.acquire(scope, payload, requestedKey);
	if (manager !== browserOperationIdempotencyManager)
		throw new Error(
			"The account or server changed. Check your tasks before continuing.",
		);
	return lease;
}

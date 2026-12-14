"use client";

import { getBrowserBackendRevision } from "@/lib/backend-connection";
import {
	isRetryableSettingsError,
	patchUserSettings,
	UserSettingsTransportError,
} from "@/lib/user-settings-transport";
import {
	DEVICE_SETTING_KEYS,
	isDeviceSettingKey,
	isUserSettingKey,
	isWorkbenchViewSetting,
	MAX_USER_SETTING_VALUE_LENGTH,
	normalizeUserSettingUpdates,
	PORTABLE_USER_SETTING_KEYS,
	USER_SETTINGS_CACHE_VERSION_KEY,
	USER_SETTINGS_OWNER_KEY,
	USER_SETTINGS_PENDING_KEY_PREFIX,
	USER_SETTINGS_SCHEMA_VERSION,
	type UserSettingsSnapshot,
} from "@/lib/user-settings-types";

export const USER_SETTINGS_QUERY_KEY = ["user-settings"] as const;
export const USER_SETTINGS_CHANGED_EVENT = "hubuum:user-settings-changed";
export const USER_SETTINGS_SYNC_STATUS_EVENT =
	"hubuum:user-settings-sync-status";

export type UserSettingsSyncStatus =
	| "disabled"
	| "idle"
	| "syncing"
	| "synced"
	| "degraded";

const FLUSH_DEBOUNCE_MS = 250;
const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 30_000;

let activePrincipalId: number | null = null;
let syncEnabled = false;
let syncStatus: UserSettingsSyncStatus = "disabled";
let flushTimer: number | null = null;
let flushInFlight: Promise<void> | null = null;
let retryAttempt = 0;
const pendingUpdates = new Map<string, string | null>();
// A successful write can race a refresh whose server render already read the
// older settings. Keep the local value until a later snapshot confirms it.
const unconfirmedUpdates = new Map<string, string | null>();

// Another tab can replace the shared cache while this page is still mounted.
function ownsSettingsCache(): boolean {
	const revision = getBrowserBackendRevision();
	const owner = activePrincipalId === null ? null : String(activePrincipalId);
	return (
		(!revision ||
			window.localStorage.getItem("hubuum.backend-revision") === revision) &&
		window.localStorage.getItem(USER_SETTINGS_OWNER_KEY) === owner
	);
}

export function readCachedSetting(key: string): string | null {
	if (typeof window === "undefined") return null;
	try {
		return ownsSettingsCache() ? window.localStorage.getItem(key) : null;
	} catch {
		return null;
	}
}

function listPortableSettingKeys(): string[] {
	const keys: string[] = [];
	for (let index = 0; index < window.localStorage.length; index += 1) {
		const key = window.localStorage.key(index);
		if (key && isUserSettingKey(key)) keys.push(key);
	}
	return keys;
}

export function savedWorkbenchKeys() {
	try {
		return ownsSettingsCache()
			? listPortableSettingKeys().filter(isWorkbenchViewSetting)
			: [];
	} catch {
		return [];
	}
}

function clearPortableSettingValues(): void {
	for (const key of listPortableSettingKeys()) {
		window.localStorage.removeItem(key);
	}
}

function pendingStorageKey(principalId: number): string {
	return `${USER_SETTINGS_PENDING_KEY_PREFIX}${principalId}`;
}

function readPersistedUnconfirmedUpdates(
	principalId: number,
): Record<string, string | null> {
	try {
		const raw = window.localStorage.getItem(pendingStorageKey(principalId));
		if (!raw) return {};
		return normalizeUserSettingUpdates(JSON.parse(raw)) ?? {};
	} catch {
		return {};
	}
}

function persistUnconfirmedUpdates(): void {
	if (activePrincipalId === null) return;
	try {
		if (!ownsSettingsCache()) return;
		const key = pendingStorageKey(activePrincipalId);
		if (unconfirmedUpdates.size === 0) {
			window.localStorage.removeItem(key);
			return;
		}
		window.localStorage.setItem(
			key,
			JSON.stringify(Object.fromEntries(unconfirmedUpdates)),
		);
	} catch {
		// The in-memory state still gives this tab a chance to retry.
	}
}

function settingMatchesSnapshot(
	snapshot: UserSettingsSnapshot,
	key: string,
	value: string | null,
): boolean {
	return value === null
		? snapshot.settings[key] === undefined
		: snapshot.settings[key] === value;
}

function applyUpdatesToCache(updates: Record<string, string | null>): void {
	for (const [key, value] of Object.entries(updates)) {
		if (!isUserSettingKey(key)) continue;
		if (value === null) window.localStorage.removeItem(key);
		else window.localStorage.setItem(key, value);
	}
}

function setSyncStatus(status: UserSettingsSyncStatus): void {
	if (syncStatus === status) return;
	syncStatus = status;
	window.dispatchEvent(
		new CustomEvent(USER_SETTINGS_SYNC_STATUS_EVENT, { detail: { status } }),
	);
}

export function getUserSettingsSyncStatus(): UserSettingsSyncStatus {
	return syncStatus;
}

export function isUserSettingsSyncInitialized(): boolean {
	return syncEnabled;
}

export function markUserSettingsSyncDegraded(): void {
	if (typeof window !== "undefined") setSyncStatus("degraded");
}

export function loadSettingsCache(
	principalId: number | null,
	snapshot: UserSettingsSnapshot | null,
	source: "initial" | "refresh",
): void {
	try {
		if (source === "initial")
			prepareUserSettingsConnection(getBrowserBackendRevision());
		else if (!ownsSettingsCache()) return;
		if (
			snapshot &&
			principalId !== null &&
			snapshot.principalId !== principalId
		)
			return;
		if (snapshot) initializeUserSettings(snapshot);
		else prepareUserSettingsCache(principalId);
	} catch {
		// A blocked storage area or exhausted quota must not prevent sign-in.
		disableUserSettingsSync();
	}
}

export function prepareUserSettingsCache(principalId: number | null): void {
	if (typeof window === "undefined") return;
	const owner = window.localStorage.getItem(USER_SETTINGS_OWNER_KEY);
	const nextOwner = principalId === null ? null : String(principalId);
	const cacheVersion = window.localStorage.getItem(
		USER_SETTINGS_CACHE_VERSION_KEY,
	);
	const hasIncompatibleCache =
		cacheVersion !== null &&
		cacheVersion !== String(USER_SETTINGS_SCHEMA_VERSION);

	if (nextOwner === null || owner !== nextOwner || hasIncompatibleCache) {
		clearPortableSettingValues();
	}
	if (nextOwner === null || owner !== nextOwner) {
		window.localStorage.removeItem(DEVICE_SETTING_KEYS.recentItems);
	}

	pendingUpdates.clear();
	unconfirmedUpdates.clear();
	activePrincipalId = principalId;
	syncEnabled = false;
	retryAttempt = 0;
	if (principalId === null) {
		window.localStorage.removeItem(USER_SETTINGS_OWNER_KEY);
		window.localStorage.removeItem(USER_SETTINGS_CACHE_VERSION_KEY);
		setSyncStatus("disabled");
		return;
	}

	window.localStorage.setItem(USER_SETTINGS_OWNER_KEY, String(principalId));
	window.localStorage.setItem(
		USER_SETTINGS_CACHE_VERSION_KEY,
		String(USER_SETTINGS_SCHEMA_VERSION),
	);
	const persisted = readPersistedUnconfirmedUpdates(principalId);
	for (const [key, value] of Object.entries(persisted)) {
		pendingUpdates.set(key, value);
		unconfirmedUpdates.set(key, value);
	}
	applyUpdatesToCache(persisted);
	setSyncStatus("idle");
}

export function initializeUserSettings(snapshot: UserSettingsSnapshot): void {
	if (typeof window === "undefined") return;
	if (syncEnabled && activePrincipalId === snapshot.principalId) return;

	const owner = window.localStorage.getItem(USER_SETTINGS_OWNER_KEY);
	const principalOwner = String(snapshot.principalId);
	if (owner !== principalOwner) {
		window.localStorage.removeItem(DEVICE_SETTING_KEYS.recentItems);
	}
	const migration: Record<string, string> = {};
	if (owner === null) {
		for (const key of listPortableSettingKeys()) {
			if (snapshot.settings[key] !== undefined) continue;
			const value = window.localStorage.getItem(key);
			if (value !== null) migration[key] = value;
		}
	}

	const persisted = readPersistedUnconfirmedUpdates(snapshot.principalId);
	const unresolvedUpdates = Object.fromEntries(
		Object.entries({ ...migration, ...persisted }).filter(
			([key, value]) => !settingMatchesSnapshot(snapshot, key, value),
		),
	);
	clearPortableSettingValues();
	applyUpdatesToCache(
		Object.fromEntries(
			Object.entries(snapshot.settings).filter(([key]) =>
				isUserSettingKey(key),
			),
		),
	);
	applyUpdatesToCache(unresolvedUpdates);
	window.localStorage.setItem(USER_SETTINGS_OWNER_KEY, principalOwner);
	window.localStorage.setItem(
		USER_SETTINGS_CACHE_VERSION_KEY,
		String(USER_SETTINGS_SCHEMA_VERSION),
	);

	activePrincipalId = snapshot.principalId;
	syncEnabled = true;
	retryAttempt = 0;
	pendingUpdates.clear();
	unconfirmedUpdates.clear();
	for (const [key, value] of Object.entries(unresolvedUpdates)) {
		pendingUpdates.set(key, value);
		unconfirmedUpdates.set(key, value);
	}
	persistUnconfirmedUpdates();
	setSyncStatus(pendingUpdates.size > 0 ? "idle" : "synced");
	if (pendingUpdates.size > 0) scheduleFlush();
}

export function disableUserSettingsSync(): void {
	syncEnabled = false;
	activePrincipalId = null;
	if (flushTimer !== null) window.clearTimeout(flushTimer);
	flushTimer = null;
	pendingUpdates.clear();
	unconfirmedUpdates.clear();
	retryAttempt = 0;
	setSyncStatus("disabled");
}

export function clearUserSettingsForLogout(): void {
	if (typeof window === "undefined") return;
	try {
		if (activePrincipalId === null || ownsSettingsCache()) clearAccountCache();
	} catch {
		// Navigation after logout must still work when browser storage is blocked.
	} finally {
		disableUserSettingsSync();
	}
}

function clearAccountCache(): void {
	const accent = window.localStorage.getItem(PORTABLE_USER_SETTING_KEYS.accent);
	const secondaryAccent = window.localStorage.getItem(
		PORTABLE_USER_SETTING_KEYS.secondaryAccent,
	);
	// Remove account data before any optional writes that could exceed quota.
	clearPortableSettingValues();
	window.localStorage.removeItem(DEVICE_SETTING_KEYS.recentItems);
	window.localStorage.removeItem(USER_SETTINGS_OWNER_KEY);
	window.localStorage.removeItem(USER_SETTINGS_CACHE_VERSION_KEY);
	if (accent === null) {
		window.localStorage.removeItem(DEVICE_SETTING_KEYS.loginAccent);
	} else {
		window.localStorage.setItem(DEVICE_SETTING_KEYS.loginAccent, accent);
	}
	if (secondaryAccent === null) {
		window.localStorage.removeItem(DEVICE_SETTING_KEYS.loginSecondaryAccent);
	} else {
		window.localStorage.setItem(
			DEVICE_SETTING_KEYS.loginSecondaryAccent,
			secondaryAccent,
		);
	}
}

export function prepareUserSettingsConnection(revision?: string): void {
	if (typeof window === "undefined" || !revision) return;
	const previous = window.localStorage.getItem("hubuum.backend-revision");
	if (
		previous !== revision &&
		(previous !== null ||
			(!revision.startsWith("environment:") && !revision.startsWith("legacy:")))
	) {
		disableUserSettingsSync();
		clearAccountCache();
		for (let index = window.localStorage.length - 1; index >= 0; index--) {
			const key = window.localStorage.key(index);
			if (key?.startsWith(USER_SETTINGS_PENDING_KEY_PREFIX))
				window.localStorage.removeItem(key);
		}
	}
	window.localStorage.setItem("hubuum.backend-revision", revision);
}

function scheduleFlush(delayMs = FLUSH_DEBOUNCE_MS): void {
	if (!syncEnabled || flushTimer !== null) return;
	flushTimer = window.setTimeout(() => {
		flushTimer = null;
		void flushUserSettings();
	}, delayMs);
}

function mergeFailedUpdates(updates: Record<string, string | null>): void {
	for (const [key, value] of Object.entries(updates)) {
		if (!pendingUpdates.has(key)) pendingUpdates.set(key, value);
	}
}

function discardUnconfirmedUpdates(
	updates: Record<string, string | null>,
): void {
	for (const [key, value] of Object.entries(updates)) {
		if (unconfirmedUpdates.get(key) === value) {
			unconfirmedUpdates.delete(key);
		}
	}
}

export function flushUserSettings(
	options: { keepalive?: boolean } = {},
): Promise<void> {
	if (flushInFlight) {
		return flushInFlight.then(() =>
			pendingUpdates.size > 0 ? flushUserSettings(options) : undefined,
		);
	}
	if (!syncEnabled || activePrincipalId === null || pendingUpdates.size === 0) {
		return Promise.resolve();
	}

	if (flushTimer !== null) {
		window.clearTimeout(flushTimer);
		flushTimer = null;
	}
	const principalId = activePrincipalId;
	const updates = Object.fromEntries(pendingUpdates);
	pendingUpdates.clear();
	setSyncStatus("syncing");

	flushInFlight = patchUserSettings(updates, { ...options, principalId })
		.then((snapshot) => {
			if (!syncEnabled || activePrincipalId !== principalId) return;
			// The PATCH response can confirm a layout immediately. Replaying
			// it at the next login could undo a later resize on another device.
			if (snapshot?.principalId === principalId) {
				for (const [key, value] of Object.entries(updates)) {
					if (
						isWorkbenchViewSetting(key) &&
						settingMatchesSnapshot(snapshot, key, value)
					)
						discardUnconfirmedUpdates({ [key]: value });
				}
			}
			retryAttempt = 0;
			persistUnconfirmedUpdates();
			setSyncStatus(pendingUpdates.size > 0 ? "idle" : "synced");
		})
		.catch((error: unknown) => {
			if (!syncEnabled || activePrincipalId !== principalId) return;
			const retryable = isRetryableSettingsError(error);
			const preserveForNextSession =
				error instanceof UserSettingsTransportError &&
				(error.status === 401 || error.status === 403);
			if (retryable || preserveForNextSession) {
				mergeFailedUpdates(updates);
			} else {
				discardUnconfirmedUpdates(updates);
			}
			persistUnconfirmedUpdates();
			setSyncStatus("degraded");
			if (retryable) {
				retryAttempt += 1;
				const retryDelay = Math.min(
					RETRY_MAX_MS,
					RETRY_BASE_MS * 2 ** (retryAttempt - 1),
				);
				scheduleFlush(retryDelay);
			}
		})
		.finally(() => {
			flushInFlight = null;
			if (
				syncEnabled &&
				activePrincipalId === principalId &&
				pendingUpdates.size > 0 &&
				flushTimer === null &&
				syncStatus !== "degraded"
			) {
				scheduleFlush(0);
			}
		});

	return flushInFlight;
}

function announceSettingChange(key: string): void {
	window.dispatchEvent(
		new CustomEvent(USER_SETTINGS_CHANGED_EVENT, { detail: { key } }),
	);
}

export function writeUserSetting(key: string, value: string): boolean {
	if (
		typeof window === "undefined" ||
		!isUserSettingKey(key) ||
		value.length > MAX_USER_SETTING_VALUE_LENGTH
	) {
		return false;
	}
	try {
		if (!ownsSettingsCache()) return false;
		if (window.localStorage.getItem(key) === value) return true;
		window.localStorage.setItem(key, value);
		if (activePrincipalId !== null) {
			pendingUpdates.set(key, value);
			unconfirmedUpdates.set(key, value);
			persistUnconfirmedUpdates();
			if (syncEnabled) {
				setSyncStatus("idle");
				scheduleFlush();
			}
		}
		announceSettingChange(key);
		return true;
	} catch {
		return false;
	}
}

export function removeUserSetting(key: string): boolean {
	if (typeof window === "undefined" || !isUserSettingKey(key)) return false;
	try {
		if (!ownsSettingsCache()) return false;
		if (window.localStorage.getItem(key) === null) return true;
		window.localStorage.removeItem(key);
		if (activePrincipalId !== null) {
			pendingUpdates.set(key, null);
			unconfirmedUpdates.set(key, null);
			persistUnconfirmedUpdates();
			if (syncEnabled) {
				setSyncStatus("idle");
				scheduleFlush();
			}
		}
		announceSettingChange(key);
		return true;
	} catch {
		return false;
	}
}

export function writeDeviceSetting(key: string, value: string): boolean {
	if (typeof window === "undefined" || !isDeviceSettingKey(key)) return false;
	try {
		if (!ownsSettingsCache()) return false;
		if (window.localStorage.getItem(key) === value) return true;
		window.localStorage.setItem(key, value);
		announceSettingChange(key);
		return true;
	} catch {
		return false;
	}
}

export function removeDeviceSetting(key: string): boolean {
	if (typeof window === "undefined" || !isDeviceSettingKey(key)) return false;
	try {
		if (!ownsSettingsCache()) return false;
		if (window.localStorage.getItem(key) === null) return true;
		window.localStorage.removeItem(key);
		announceSettingChange(key);
		return true;
	} catch {
		return false;
	}
}

export function resetUserSettingsSyncForTests(): void {
	if (typeof window !== "undefined" && flushTimer !== null) {
		window.clearTimeout(flushTimer);
	}
	activePrincipalId = null;
	syncEnabled = false;
	syncStatus = "disabled";
	flushTimer = null;
	flushInFlight = null;
	retryAttempt = 0;
	pendingUpdates.clear();
	unconfirmedUpdates.clear();
}

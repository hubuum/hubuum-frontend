"use client";

import { useSyncExternalStore } from "react";

import {
	readCachedSetting,
	savedWorkbenchKeys,
	USER_SETTINGS_CHANGED_EVENT,
} from "@/lib/user-settings-client";

function subscribe(listener: () => void) {
	window.addEventListener(USER_SETTINGS_CHANGED_EVENT, listener);
	return () =>
		window.removeEventListener(USER_SETTINGS_CHANGED_EVENT, listener);
}

export function usePortableSetting(key: string) {
	return useSyncExternalStore(
		subscribe,
		() => readCachedSetting(key),
		() => null,
	);
}

export function useHasWorkbenchViews() {
	return useSyncExternalStore(
		subscribe,
		() => savedWorkbenchKeys().length > 0,
		() => false,
	);
}

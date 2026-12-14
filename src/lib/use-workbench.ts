"use client";

import { usePathname } from "next/navigation";
import {
	type RefObject,
	useEffect,
	useMemo,
	useSyncExternalStore,
} from "react";
import { useEscapeToCancel } from "@/lib/use-escape-to-cancel";
import { usePortableSetting } from "@/lib/use-portable-setting";
import {
	readCachedSetting,
	removeUserSetting,
	writeUserSetting,
} from "@/lib/user-settings-client";
import { PORTABLE_USER_SETTING_KEYS } from "@/lib/user-settings-types";
import {
	parseWorkbenchView,
	updateWorkbenchView,
	type WorkbenchView,
} from "@/lib/workbench-layout";

export function useWorkbenchView() {
	const key = PORTABLE_USER_SETTING_KEYS.workbenchView(usePathname());
	const raw = usePortableSetting(key);
	const view = useMemo(() => parseWorkbenchView(raw), [raw]);
	function save(changes: WorkbenchView) {
		const next = updateWorkbenchView(readCachedSetting(key), changes);
		if (next === null) removeUserSetting(key);
		else writeUserSetting(key, next);
	}
	return { view, save };
}

const sheetQuery = "(max-width: 820px)";
function watchSheet(change: () => void) {
	const media = window.matchMedia(sheetQuery);
	media.addEventListener("change", change);
	return () => media.removeEventListener("change", change);
}

export function useSheetViewport() {
	return useSyncExternalStore(
		watchSheet,
		() => window.matchMedia(sheetQuery).matches,
		() => false,
	);
}

// A dock never traps focus. Return to the launcher unless the user has
// already moved back to another control in the work area.
export function useWorkbenchFocus(
	panel: RefObject<HTMLElement | null>,
	close: () => void,
	presentation: "workbench" | "ledger" | "trail" | "modal",
) {
	useEscapeToCancel({
		enabled: presentation !== "modal",
		onCancel: close,
		ignoreSelector: "[data-escape-popover]",
	});
	useEffect(() => {
		if (presentation === "modal" || presentation === "trail") return;
		const previous = document.activeElement;
		const preview = panel.current;
		if (!preview) return;
		if (presentation === "ledger")
			preview.scrollIntoView({ block: "nearest", inline: "nearest" });
		preview
			.querySelector<HTMLButtonElement>(".preview-close")
			?.focus({ preventScroll: true });
		return () => {
			if (
				previous instanceof HTMLElement &&
				previous.isConnected &&
				(document.activeElement === document.body ||
					preview.contains(document.activeElement))
			)
				previous.focus({ preventScroll: true });
		};
	}, [panel, presentation]);
}

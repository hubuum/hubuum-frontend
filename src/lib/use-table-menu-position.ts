import { type RefObject, useLayoutEffect, useRef } from "react";

export function useTableMenuPosition(
	rootRef: RefObject<HTMLElement | null>,
	isOpen: boolean,
) {
	const menuRef = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => {
		if (!isOpen) return;
		const root = rootRef.current;
		const menu = menuRef.current;
		if (!root || !menu) return;
		const position = () => {
			if (window.getComputedStyle(menu).position === "fixed") {
				menu.style.removeProperty("left");
				menu.style.removeProperty("right");
				menu.style.maxHeight = `${Math.max(160, window.innerHeight - menu.getBoundingClientRect().top - 16)}px`;
				return;
			}
			const anchor = root.getBoundingClientRect();
			const bounds = menu.getBoundingClientRect();
			const left = Math.max(
				8,
				Math.min(
					anchor.right - bounds.width,
					document.documentElement.clientWidth - bounds.width - 8,
				),
			);
			menu.style.left = `${left - anchor.left}px`;
			menu.style.right = "auto";
			menu.style.maxHeight = `${Math.max(160, window.innerHeight - bounds.top - 16)}px`;
		};
		position();
		const observer = new ResizeObserver(position);
		observer.observe(root);
		observer.observe(menu);
		window.addEventListener("resize", position);
		window.addEventListener("scroll", position, true);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", position);
			window.removeEventListener("scroll", position, true);
		};
	}, [isOpen, rootRef]);
	return menuRef;
}

"use client";

import {
	type PointerEvent,
	useCallback,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { useWorkbenchView } from "@/lib/use-workbench";
import { paneBounds, paneShare } from "@/lib/workbench-layout";

type Metrics = {
	width: number;
	current: number;
	gap: number;
	min: number;
	max: number;
};

type Drag = { id: number; x: number; start: number; value: number };

// The separator overlays the grid gap. Existing media queries decide when
// there are two tracks, and the grid's own template supplies the reset size.
export function WorkbenchDivider({
	pane = "split",
	label,
	leftRem = 20,
	rightRem = 20,
}: {
	pane?: "inspector" | "split" | "history";
	label: string;
	leftRem?: number;
	rightRem?: number;
}) {
	const { view, save } = useWorkbenchView();
	const handle = useRef<HTMLHRElement>(null);
	const [metrics, setMetrics] = useState<Metrics | null>(null);
	const [drag, setDrag] = useState<Drag | null>(null);

	const measure = useCallback(() => {
		const grid = handle.current?.parentElement;
		if (!grid) return;
		const style = getComputedStyle(grid);
		const tracks = style.gridTemplateColumns.split(" ").map(Number.parseFloat);
		const [left, right] = tracks;
		if (tracks.length !== 2 || !left || !right || style.display !== "grid") {
			setMetrics(null);
			setDrag(null);
			return;
		}
		const rem = Number.parseFloat(
			getComputedStyle(document.documentElement).fontSize,
		);
		const width = left + right;
		setMetrics({
			width,
			gap: Number.parseFloat(style.columnGap) || 0,
			current: Math.round((1000 * left) / width) / 10,
			...paneBounds(width, leftRem * rem, rightRem * rem),
		});
	}, [leftRem, rightRem]);
	useLayoutEffect(() => {
		const grid = handle.current?.parentElement;
		if (!grid) return;
		const observer = new ResizeObserver(measure);
		observer.observe(grid);
		// A builder can be hidden or an inspector can open without changing
		// the overall grid width.
		const adjacent = handle.current?.previousElementSibling;
		if (adjacent) observer.observe(adjacent);
		return () => observer.disconnect();
	}, [measure]);

	const requested = drag?.value ?? view[pane];
	const share =
		metrics && requested !== undefined
			? paneShare(requested, metrics)
			: undefined;
	// Pointer and keyboard events may arrive before the next observer tick.
	// Use the live share and remeasure immediately when restoring CSS defaults.
	const current = share ?? metrics?.current;
	useLayoutEffect(() => {
		const grid = handle.current?.parentElement;
		if (!grid) return;
		if (share === undefined) {
			measure();
			return;
		}
		grid.style.setProperty(
			"--workbench-columns",
			`minmax(0, ${share}fr) minmax(0, ${100 - share}fr)`,
		);
		return () => {
			grid.style.removeProperty("--workbench-columns");
		};
	}, [share, measure]);

	function moved(event: PointerEvent) {
		if (!drag || !metrics || drag.id !== event.pointerId) return;
		return paneShare(
			drag.start + ((event.clientX - drag.x) * 100) / metrics.width,
			metrics,
		);
	}

	function commit(value?: number) {
		save({ [pane]: value });
	}

	return (
		<hr
			ref={handle}
			className="workbench-divider"
			hidden={!metrics}
			data-dragging={drag ? "" : undefined}
			aria-orientation="vertical"
			aria-label={label}
			aria-valuemin={metrics?.min}
			aria-valuemax={metrics?.max}
			aria-valuenow={current}
			aria-valuetext={metrics ? `Left pane ${current}%` : undefined}
			tabIndex={0}
			title="Drag or use the arrow keys to resize. Double-click or press Enter to reset."
			style={{ left: -(metrics?.gap ?? 0) / 2 }}
			onPointerDown={(event) => {
				if (current === undefined || !event.isPrimary || event.button !== 0)
					return;
				event.preventDefault();
				event.currentTarget.focus({ preventScroll: true });
				event.currentTarget.setPointerCapture(event.pointerId);
				setDrag({
					id: event.pointerId,
					x: event.clientX,
					start: current,
					value: current,
				});
			}}
			onPointerMove={(event) => {
				const value = moved(event);
				if (drag && value !== undefined && value !== drag.value)
					setDrag({ ...drag, value });
			}}
			onPointerUp={(event) => {
				const value = moved(event);
				if (value === undefined || !drag) return;
				setDrag(null);
				if (value !== drag.start) commit(value);
			}}
			onLostPointerCapture={() => setDrag(null)}
			onDoubleClick={() => commit()}
			onKeyDown={(event) => {
				if (
					!metrics ||
					current === undefined ||
					event.ctrlKey ||
					event.metaKey ||
					event.altKey
				)
					return;
				const step = event.shiftKey ? 10 : 2;
				if (drag) {
					if (event.key !== "Escape") return;
					event.currentTarget.releasePointerCapture(drag.id);
					setDrag(null);
				} else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
					commit(
						paneShare(
							current + (event.key === "ArrowLeft" ? -step : step),
							metrics,
						),
					);
				} else if (event.key === "Home") commit(metrics.min);
				else if (event.key === "End") commit(metrics.max);
				else if (event.key === "Enter") commit();
				else return;
				event.preventDefault();
				event.stopPropagation();
			}}
		/>
	);
}

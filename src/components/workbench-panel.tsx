"use client";

import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { WorkbenchDivider } from "@/components/workbench-divider";
import {
	CreateModal,
	type ModalRecordNavigation,
} from "@/components/create-modal";
import {
	useSheetViewport,
	useWorkbenchFocus,
	useWorkbenchView,
} from "@/lib/use-workbench";

export function WorkflowDesk({
	className,
	inspector,
	collapsed,
	children,
}: {
	className: string;
	inspector: ReactNode;
	collapsed?: boolean;
	children: ReactNode;
}) {
	return (
		<div className="workbench-split workflow-desk">
			<section
				className={`stack workflow-page ${className}`}
				data-collapsed={collapsed}
			>
				{children}
			</section>
			{inspector}
		</div>
	);
}

type PanelProps = {
	title: string;
	onClose: () => void;
	navigation?: ModalRecordNavigation;
	children: ReactNode;
};

export function WorkbenchPanel({
	title,
	onClose,
	navigation,
	children,
}: PanelProps) {
	const sheet = useSheetViewport();
	const { view, save } = useWorkbenchView();
	const expanded = view.expanded ?? false;
	const panel = useRef<HTMLElement>(null);
	useWorkbenchFocus(panel, onClose, sheet ? "modal" : "workbench");
	useEffect(() => {
		if (title) panel.current?.scrollTo(0, 0);
	}, [title]);
	if (sheet)
		return (
			<CreateModal open title={title} onClose={onClose} navigation={navigation}>
				{children}
			</CreateModal>
		);

	const inspector = (
		<section
			className="workbench-panel"
			data-expanded={expanded}
			ref={panel}
			role="dialog"
			aria-modal="false"
			aria-label={title}
			onKeyDown={(event) => {
				if (
					!navigation ||
					event.defaultPrevented ||
					event.ctrlKey ||
					event.altKey ||
					event.metaKey ||
					event.shiftKey ||
					!(event.target instanceof HTMLElement) ||
					event.target.closest("input,textarea,select,[contenteditable=true]")
				)
					return;
				const step =
					event.key === "ArrowLeft" || event.key === "ArrowUp"
						? navigation.onPrevious
						: event.key === "ArrowRight" || event.key === "ArrowDown"
							? navigation.onNext
							: undefined;
				if (step) {
					event.preventDefault();
					step();
					panel.current
						?.querySelector<HTMLButtonElement>(".preview-close")
						?.focus({ preventScroll: true });
				}
			}}
		>
			<header className="workbench-panel-bar">
				<h3 aria-live="polite">{title}</h3>
				{navigation && navigation.total > 1 && (
					<>
						<button
							type="button"
							className="ghost"
							aria-label={`Previous ${navigation.itemLabel}`}
							disabled={!navigation.onPrevious}
							onClick={navigation.onPrevious}
						>
							↑
						</button>
						<small>
							{navigation.current} / {navigation.total}
						</small>
						<button
							type="button"
							className="ghost"
							aria-label={`Next ${navigation.itemLabel}`}
							disabled={!navigation.onNext}
							onClick={navigation.onNext}
						>
							↓
						</button>
					</>
				)}
				<button
					type="button"
					className="ghost"
					aria-pressed={expanded}
					onClick={() => save({ expanded: !expanded })}
				>
					{expanded ? "Dock" : "Expand"}
				</button>
				<button
					type="button"
					className="ghost preview-close"
					aria-label="Close dialog"
					onClick={onClose}
				>
					×
				</button>
			</header>
			<div className="workbench-body">{children}</div>
		</section>
	);
	return (
		<>
			{inspector}
			{!expanded && (
				<WorkbenchDivider
					pane="inspector"
					label="Resize inspector"
					rightRem={21}
				/>
			)}
		</>
	);
}

// Keep only the ID. Counts, progress and other facts come from the current
// result page, even when polling changes the order of the rows.
export function useWorkbenchRows<T extends { id: number }>(
	rows: readonly T[],
	itemLabel: string,
) {
	const [id, select] = useState<number | null>(null);
	const index = rows.findIndex((row) => row.id === id);
	const current = rows[index];
	useEffect(() => {
		if (index < 0) select(null);
	}, [index]);
	return {
		current,
		select,
		trigger: (row: T, label: string) => (
			<button
				type="button"
				className="ghost peek-trigger"
				aria-label={`Preview ${label}`}
				aria-pressed={id === row.id}
				title={`Preview ${label}`}
				onClick={() => select(row.id === id ? null : row.id)}
			>
				<PeekIcon />
			</button>
		),
		panel: (render: (row: T) => ReactNode) =>
			current ? (
				<WorkbenchPanel
					title={`${itemLabel} #${current.id}`}
					onClose={() => select(null)}
					navigation={{
						itemLabel: itemLabel.toLowerCase(),
						current: index + 1,
						total: rows.length,
						onPrevious:
							index > 0 ? () => select(rows[index - 1].id) : undefined,
						onNext:
							index + 1 < rows.length
								? () => select(rows[index + 1].id)
								: undefined,
					}}
				>
					<div key={current.id}>{render(current)}</div>
				</WorkbenchPanel>
			) : null,
	};
}

export function RecordFacts({
	name,
	href,
	facts,
	children,
}: {
	name: string;
	href: string;
	facts: Record<string, ReactNode>;
	children?: ReactNode;
}) {
	return (
		<div className="stack record-facts">
			<h3>{name}</h3>
			<dl>
				{Object.entries(facts).map(([label, value]) => (
					<div key={label}>
						<dt>{label}</dt>
						<dd>{value ?? "—"}</dd>
					</div>
				))}
			</dl>
			<div className="action-row">
				<Link
					className="link-chip link-chip--primary"
					prefetch={false}
					href={href}
				>
					Open full record
				</Link>
				{children}
			</div>
		</div>
	);
}

export function PeekIcon() {
	return (
		<svg
			viewBox="0 0 24 24"
			width="18"
			height="18"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			aria-hidden="true"
		>
			<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
			<circle cx="12" cy="12" r="3" />
		</svg>
	);
}

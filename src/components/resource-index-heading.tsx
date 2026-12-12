"use client";

import type { ReactNode } from "react";

import {
	type CreateSection,
	OPEN_CREATE_EVENT,
	usesInlineCreate,
} from "@/lib/create-events";

type ResourceIndexHeadingProps = {
	compactSummary?: readonly string[];
	context?: ReactNode;
	createLabel: string;
	createSection: CreateSection;
	pageSizePicker?: ReactNode;
	summary: readonly string[];
	title: string;
};

function IconPlus() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d="M19 11H13V5h-2v6H5v2h6v6h2v-6h6z" fill="currentColor" />
		</svg>
	);
}

export function ResourceIndexHeading({
	compactSummary,
	context,
	createLabel,
	createSection,
	pageSizePicker,
	summary,
	title,
}: ResourceIndexHeadingProps) {
	function openCreateModal() {
		window.dispatchEvent(
			new CustomEvent(OPEN_CREATE_EVENT, {
				detail: { section: createSection },
			}),
		);
	}

	const objects = createSection === "objects";
	const compact = usesInlineCreate(createSection);
	const count = summary.length ? (
		<span
			className="resource-index-summary"
			aria-live="polite"
			title={compactSummary ? summary.join(", ") : undefined}
		>
			<span className="sr-only">{summary.join(", ")}</span>
			{(compactSummary ?? summary).map((segment) => (
				<span
					aria-hidden="true"
					className="resource-index-summary-item"
					key={segment}
				>
					{segment}
				</span>
			))}
		</span>
	) : null;
	const create = (
		<button
			type="button"
			className="create-button resource-index-create"
			onClick={openCreateModal}
			aria-label={createLabel}
			title={createLabel}
		>
			<IconPlus />
			{!compact ? (
				<span className="create-button-text">{createLabel}</span>
			) : null}
		</button>
	);

	return (
		<div className="resource-index-heading">
			<h2 className={objects ? "sr-only" : undefined}>{title}</h2>
			{context}
			{compact ? (
				<div className="object-count-create">
					<span aria-hidden="true">(</span>
					{pageSizePicker ? (
						<span className="object-page-size">
							{count}
							{pageSizePicker}
						</span>
					) : (
						count
					)}
					{create}
					<span aria-hidden="true">)</span>
				</div>
			) : (
				<>
					{count}
					{create}
				</>
			)}
		</div>
	);
}

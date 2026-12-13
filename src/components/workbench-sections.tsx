"use client";

import type { ReactNode } from "react";
import { useWorkbenchView } from "@/lib/use-workbench";

// Keep form controls mounted so switching tools preserves their drafts.
export function WorkbenchSections({
	name,
	sections,
}: {
	name: string;
	sections: readonly { label: string; content: ReactNode }[];
}) {
	const { view, save } = useWorkbenchView();
	const current = sections.find(
		(section) => section.label === view.section,
	)?.label;
	return (
		<div className="stack workbench-sections">
			<fieldset className="section-switch" aria-label={name}>
				<button
					className="ghost"
					type="button"
					aria-pressed={current === undefined}
					onClick={() => save({ section: undefined })}
				>
					All sections
				</button>
				{sections.map(({ label }) => (
					<button
						type="button"
						className="ghost"
						key={label}
						aria-pressed={current === label}
						onClick={() =>
							save({ section: current === label ? undefined : label })
						}
					>
						{label}
					</button>
				))}
			</fieldset>
			{sections.map(({ label, content }) => (
				<div
					key={label}
					className="section-body"
					hidden={current !== undefined && current !== label}
				>
					{content}
				</div>
			))}
		</div>
	);
}

// Use the existing fragment links as the selection so Back and Forward
// work in either mode. An edit always brings the full form back into view.
export function DetailSectionMode({ editing }: { editing: boolean }) {
	const { view, save } = useWorkbenchView();
	const focused = view.focused ?? false;
	if (editing) return null;
	return (
		<>
			<button
				type="button"
				className="ghost detail-focus"
				aria-pressed={focused}
				title="Use the section links to show one part of this record at a time"
				onClick={() => save({ focused: !focused })}
			>
				{focused ? "Show all sections" : "Focus one section"}
			</button>
			{focused && <a href="#record-overview">Overview</a>}
		</>
	);
}

"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { WorkbenchDivider } from "@/components/workbench-divider";
import {
	SavedInvestigations,
	useInvestigation,
} from "@/components/investigations";
import { QuickAccessPanel } from "@/components/quick-access-panel";
import { fetchEventsPage } from "@/lib/api/events";
import { readStringList } from "@/lib/investigation";
import { eventHistoryHref } from "@/lib/resource-history";
import {
	readCachedSetting,
	writeDeviceSetting,
	writeUserSetting,
} from "@/lib/user-settings-client";
import {
	DEVICE_SETTING_KEYS,
	PORTABLE_USER_SETTING_KEYS,
} from "@/lib/user-settings-types";

const sections = {
	work: "Continue working",
	saved: "Saved views and trails",
	activity: "Activity",
};

function Activity({ principalId }: { principalId: number }) {
	const [since, setSince] = useState<string | null>();
	const visited = useRef(false);
	const key = DEVICE_SETTING_KEYS.homeVisit(principalId);
	useEffect(() => {
		const previous = readCachedSetting(key);
		setSince(
			previous && Number.isFinite(Date.parse(previous)) ? previous : null,
		);
	}, [key]);
	const query = useQuery({
		queryKey: ["dashboard-events", principalId, since],
		enabled: since !== undefined,
		queryFn: () =>
			fetchEventsPage({
				occurred_after: since ?? undefined,
				include_total: false,
				limit: 8,
			}),
		retry: false,
	});
	useEffect(() => {
		if (query.isSuccess && !visited.current) {
			visited.current = true;
			writeDeviceSetting(key, new Date(query.dataUpdatedAt).toISOString());
		}
	}, [key, query.isSuccess, query.dataUpdatedAt]);
	return (
		<section className="card">
			<h2>{since ? "Since your last visit" : "Recent changes"}</h2>
			{query.isError ? (
				<p role="status">Activity unavailable.</p>
			) : !query.data ? (
				<p>Loading activity…</p>
			) : query.data.items.length ? (
				<ul className="investigation-list">
					{query.data.items.map((event) => {
						const href = eventHistoryHref(event);
						return (
							<li key={event.id}>
								<time dateTime={event.occurred_at}>
									{new Date(event.occurred_at).toLocaleString()}
								</time>
								<br />
								{href ? (
									<Link href={href}>{event.summary}</Link>
								) : (
									event.summary
								)}
							</li>
						);
					})}
				</ul>
			) : (
				<p className="muted">No visible changes.</p>
			)}
			<Link href="/audit">All activity</Link>
		</section>
	);
}

export function InventoryDashboard({
	principalId,
}: {
	principalId: number | null;
}) {
	const { last, lastView } = useInvestigation();
	const [hidden, setHidden] = useState<string[]>([]);
	const key = PORTABLE_USER_SETTING_KEYS.dashboard;
	useEffect(() => {
		setHidden(readStringList(readCachedSetting(key)) ?? []);
	}, []);
	return (
		<>
			<div className="home-actions">
				<form action="/search" className="workbench-search">
					<input
						type="search"
						name="q"
						aria-label="Search inventory"
						placeholder="Search collections, classes and objects"
						required
					/>
					<button type="submit">Search</button>
				</form>
				<Link href="/relations" className="link-chip">
					Relations
				</Link>
				<Link href="/tasks" className="link-chip">
					Tasks
				</Link>
				<Link href="/imports" className="link-chip">
					Import
				</Link>
				<Link href="/exports" className="link-chip">
					Export
				</Link>
				<details>
					<summary>Customize home</summary>
					<div className="investigation-actions">
						{Object.values(sections).map((section) => (
							<label key={section} className="control-check">
								<input
									type="checkbox"
									checked={!hidden.includes(section)}
									onChange={(event) => {
										const next = event.target.checked
											? hidden.filter((item) => item !== section)
											: [...hidden, section];
										setHidden(next);
										writeUserSetting(key, JSON.stringify(next));
									}}
								/>
								{section}
							</label>
						))}
					</div>
				</details>
			</div>
			<div className="dashboard-grid">
				<div className="stack dashboard-resume">
					{!hidden.includes(sections.work) ? (
						<section className="card">
							<h2>{sections.work}</h2>
							<div className="investigation-actions">
								{lastView ? (
									<Link className="link-chip" href={lastView}>
										Resume object table
									</Link>
								) : (
									<Link className="link-chip" href="/classes">
										Browse classes
									</Link>
								)}
								{last ? (
									<Link className="link-chip" href={last}>
										Resume investigation
									</Link>
								) : (
									<Link className="link-chip" href="/objects">
										Explore objects
									</Link>
								)}
							</div>
						</section>
					) : null}
					{!hidden.includes(sections.work) ? <QuickAccessPanel /> : null}
				</div>
				<div className="stack dashboard-activity">
					{!hidden.includes(sections.saved) ? (
						<section className="card">
							<h2>{sections.saved}</h2>
							<SavedInvestigations />
						</section>
					) : null}
					{principalId && !hidden.includes(sections.activity) ? (
						<Activity principalId={principalId} />
					) : null}
				</div>
				<WorkbenchDivider
					label="Resize home columns"
					leftRem={24}
					rightRem={24}
				/>
			</div>
		</>
	);
}

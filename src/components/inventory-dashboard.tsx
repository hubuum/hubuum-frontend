"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
	SavedInvestigations,
	useInvestigation,
} from "@/components/investigations";
import { QuickAccessPanel } from "@/components/quick-access-panel";
import { fetchEventsPage } from "@/lib/api/events";
import { fetchTasks } from "@/lib/api/tasking";
import { readStringList } from "@/lib/investigation";
import { eventHistoryHref } from "@/lib/resource-history";
import {
	writeDeviceSetting,
	writeUserSetting,
} from "@/lib/user-settings-client";
import {
	DEVICE_SETTING_KEYS,
	PORTABLE_USER_SETTING_KEYS,
} from "@/lib/user-settings-types";

const sections = [
	"Needs attention",
	"Continue working",
	"Saved views and trails",
	"Activity",
];

function Activity({ principalId }: { principalId: number }) {
	const [since, setSince] = useState<string | null>();
	const visited = useRef(false);
	const key = DEVICE_SETTING_KEYS.homeVisit(principalId);
	useEffect(() => {
		const previous = localStorage.getItem(key);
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

function Attention({ principalId }: { principalId: number }) {
	const tasks = useQuery({
		queryKey: ["dashboard-failed", principalId],
		queryFn: () =>
			fetchTasks({ submittedBy: principalId, status: "failed", limit: 5 }),
		retry: false,
	});
	return (
		<section className="card">
			<h2>Needs attention</h2>
			{tasks.isError ? (
				<p role="status">Task status unavailable.</p>
			) : !tasks.data ? (
				<p>Checking your tasks…</p>
			) : tasks.data.tasks.length ? (
				<>
					<p>Your latest failed tasks</p>
					<ul className="investigation-list">
						{tasks.data.tasks.map((task) => (
							<li key={task.id}>
								<Link href={`/tasks/${task.id}`}>
									{task.kind} #{task.id}
								</Link>{" "}
								· {new Date(task.created_at).toLocaleDateString()}
							</li>
						))}
					</ul>
				</>
			) : (
				<p className="muted">You have no visible failed tasks.</p>
			)}
			<Link href="/tasks">Review tasks</Link>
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
		setHidden(readStringList(localStorage.getItem(key)) ?? []);
	}, []);
	return (
		<>
			<details>
				<summary>Customize home</summary>
				<div className="investigation-actions">
					{sections.map((section) => (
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
			<div className="dashboard-grid">
				{principalId && !hidden.includes(sections[0]) ? (
					<Attention principalId={principalId} />
				) : null}
				{!hidden.includes(sections[1]) ? (
					<section className="card">
						<h2>Continue working</h2>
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
				{!hidden.includes(sections[2]) ? (
					<section className="card">
						<h2>Saved views and trails</h2>
						<SavedInvestigations />
					</section>
				) : null}
				{principalId && !hidden.includes(sections[3]) ? (
					<Activity principalId={principalId} />
				) : null}
			</div>
			{!hidden.includes(sections[1]) ? <QuickAccessPanel /> : null}
		</>
	);
}

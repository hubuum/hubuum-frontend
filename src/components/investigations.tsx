"use client";

import dynamic from "next/dynamic";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useState,
} from "react";
import { CreateModal } from "@/components/create-modal";
import type { ObjectTableContext } from "@/components/field-actions";
import {
	appendStep,
	type Bookmark,
	destination,
	parseDestination,
	parseTrail,
	readBookmarks,
	type Resource,
	resourceId,
	type Step,
	trailHref,
	viewHref,
} from "@/lib/investigation";
import { useToast } from "@/lib/toast-context";
import {
	USER_SETTINGS_CHANGED_EVENT,
	writeUserSetting,
} from "@/lib/user-settings-client";
import { PORTABLE_USER_SETTING_KEYS } from "@/lib/user-settings-types";

const Preview = dynamic(() =>
	import("@/components/resource-preview").then(
		(module) => module.ResourcePreview,
	),
);
// The source page is available only for the lifetime of an open preview.
type PreviewRow = Step & { table?: ObjectTableContext };
export type Investigation = {
	trail: Step[];
	at?: string;
	rows: PreviewRow[];
	index: number;
};
const Context = createContext<{
	peek: (step: Step, rows?: PreviewRow[], at?: string) => void;
	bookmarks: Bookmark[];
	save: (items: Bookmark[]) => boolean;
	last?: string;
	lastView?: string;
} | null>(null);

export function useInvestigation() {
	const value = useContext(Context);
	if (!value) throw new Error("Missing inventory context");
	return value;
}

export function Investigations({ children }: { children: ReactNode }) {
	const pathname = usePathname();
	const search = useSearchParams();
	const router = useRouter();
	const { showToast } = useToast();
	const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
	const [active, setActive] = useState<Investigation | null>(null);
	const [lastView, setLastView] = useState<string>();
	const [last, setLast] = useState<string>();
	const [visited, setVisited] = useState<Step[]>([]);
	const locationKey = search.toString();
	const shared =
		pathname === "/app" && search.has("step") ? search.toString() : null;

	useEffect(() => {
		const load = (event?: Event) => {
			if (
				event instanceof CustomEvent &&
				event.detail?.key !== PORTABLE_USER_SETTING_KEYS.investigations
			)
				return;
			setBookmarks(
				readBookmarks(
					localStorage.getItem(PORTABLE_USER_SETTING_KEYS.investigations),
				),
			);
		};
		load();
		window.addEventListener(USER_SETTINGS_CHANGED_EVENT, load);
		return () => window.removeEventListener(USER_SETTINGS_CHANGED_EVENT, load);
	}, []);
	useEffect(() => {
		const resource = parseDestination(pathname);
		if (resource) setVisited((previous) => appendStep(previous, { resource }));
		else setVisited([]);
	}, [pathname]);
	useEffect(() => {
		const params = new URLSearchParams(locationKey);
		const entry = pathname === "/app" ? parseTrail(params) : null;
		if (pathname === "/objects" && params.has("classId"))
			setLastView(viewHref(params));
		setActive(entry ? { ...entry, rows: [], index: 0 } : null);
	}, [pathname, locationKey]);

	function save(items: Bookmark[]) {
		if (
			!writeUserSetting(
				PORTABLE_USER_SETTING_KEYS.investigations,
				JSON.stringify(items),
			)
		) {
			showToast(
				"Could not save. Check browser storage or remove an older saved item.",
				"error",
			);
			return false;
		}
		setBookmarks(items);
		return true;
	}
	function peek(step: Step, rows: PreviewRow[] = [], at?: string) {
		setActive({
			at,
			trail: appendStep(visited, step),
			rows,
			index: rows.findIndex(
				(row) => destination(step.resource) === destination(row.resource),
			),
		});
	}
	function close() {
		if (active) setLast(trailHref(active.trail, active.at));
		setActive(null);
		if (shared) router.replace("/app", { scroll: false });
	}
	return (
		<Context.Provider value={{ peek, bookmarks, save, last, lastView }}>
			{shared && !parseTrail(new URLSearchParams(shared)) ? (
				<p role="alert">
					Invalid investigation link. Check the resource IDs and time.
				</p>
			) : null}
			{children}
			{active ? (
				<Preview investigation={active} update={setActive} close={close} />
			) : null}
		</Context.Provider>
	);
}

export function PeekButton({
	resource,
	name,
	rows,
}: {
	resource: Resource;
	name: string;
	rows?: PreviewRow[];
}) {
	const { peek } = useInvestigation();
	return (
		<button
			type="button"
			className="ghost peek-trigger"
			aria-label={`Preview ${name}`}
			title="Preview (Space)"
			onClick={() => peek({ resource, name }, rows)}
		>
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
		</button>
	);
}

export function stepLabel(step: Step) {
	return step.name ?? `${step.resource.type} #${resourceId(step.resource)}`;
}

export function CopyLink({ href }: { href: string }) {
	const { showToast } = useToast();
	return (
		<button
			type="button"
			className="ghost"
			title="Includes the current filters or resource IDs. Access is checked for each viewer."
			onClick={async () => {
				try {
					await navigator.clipboard.writeText(
						new URL(href, location.origin).href,
					);
					showToast("Link copied.", "success");
				} catch {
					showToast(
						"Clipboard unavailable. Check your browser permissions.",
						"error",
					);
				}
			}}
		>
			Copy link
		</button>
	);
}

export function SaveInvestigation({
	href,
	kind,
}: {
	href: string;
	kind: "view" | "trail";
}) {
	const [open, setOpen] = useState(false);
	const [name, setName] = useState("");
	const { bookmarks, save } = useInvestigation();
	return (
		<>
			<button type="button" className="ghost" onClick={() => setOpen(true)}>
				Save {kind}
			</button>
			{open
				? createPortal(
						<CreateModal
							open
							title={`Save ${kind}`}
							onClose={() => setOpen(false)}
						>
							<form
								className="stack"
								onSubmit={(event) => {
									event.preventDefault();
									if (
										name.trim() &&
										save([
											{ name: name.trim(), href, pinned: false },
											...bookmarks.filter((item) => item.href !== href),
										])
									) {
										setOpen(false);
										setName("");
									}
								}}
							>
								<label className="stack">
									Name
									<input
										required
										maxLength={100}
										value={name}
										onChange={(event) => setName(event.target.value)}
									/>
								</label>
								<p className="muted">
									Find this {kind} on Home. Links include{" "}
									{kind === "view"
										? "filters and column choices"
										: "resource IDs and any selected time"}
									. Recipients see only resources they can access.
								</p>
								<div className="investigation-actions">
									<button type="submit" disabled={!name.trim()}>
										Save
									</button>
									<CopyLink href={href} />
								</div>
							</form>
						</CreateModal>,
						document.body,
					)
				: null}
		</>
	);
}

export function SavedInvestigations() {
	const { bookmarks, save } = useInvestigation();
	if (!bookmarks.length)
		return (
			<p className="muted">
				Save a view from Objects or a trail from a resource preview.
			</p>
		);
	return (
		<ul className="investigation-list">
			{[...bookmarks]
				.sort((a, b) => Number(b.pinned) - Number(a.pinned))
				.map((item) => (
					<li key={item.href} className="investigation-actions">
						<Link href={item.href} prefetch={false}>
							{item.name}
						</Link>
						<small className="muted">
							{item.href.startsWith("/app") ? "Trail" : "View"}
						</small>
						<button
							type="button"
							className="ghost"
							aria-pressed={item.pinned}
							onClick={() =>
								save(
									bookmarks.map((other) =>
										other === item ? { ...item, pinned: !item.pinned } : other,
									),
								)
							}
						>
							{item.pinned ? "Unpin" : "Pin"}
						</button>
						<CopyLink href={item.href} />
						<button
							type="button"
							className="ghost"
							aria-label={`Remove ${item.name}`}
							onClick={() => save(bookmarks.filter((other) => other !== item))}
						>
							Remove
						</button>
					</li>
				))}
		</ul>
	);
}

"use client";

import { PeekButton } from "@/components/investigations";
import { parseDestination } from "@/lib/investigation";
import Link from "next/link";
import { useEffect, useState } from "react";

import type { PinnedItem, RecentItem } from "@/types/quick-access";
import { useConfirm } from "@/lib/confirm-context";
import {
	clearRecentItems,
	getRecentItems,
	removeRecentItem,
} from "@/lib/recent-items";
import {
	clearPinnedItems,
	getPinnedItems,
	unpinItem,
} from "@/lib/pinned-items";

function IconCollection() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path
				d="M10 4 8 6H4a2 2 0 0 0-2 2v1h20V8a2 2 0 0 0-2-2h-8l-2-2Zm12 7H2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2z"
				fill="currentColor"
			/>
		</svg>
	);
}

function IconClass() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path
				d="M12 3 3 7.5 12 12l9-4.5zm-9 7.7V17l9 4.5V15zm18 0L12 15v6.5L21 17z"
				fill="currentColor"
			/>
		</svg>
	);
}

function IconObject() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path
				d="M3 7 12 2l9 5v10l-9 5-9-5zm9-3.3L6 7l6 3.3L18 7zm-7 5v7l6 3.3v-7z"
				fill="currentColor"
			/>
		</svg>
	);
}

function IconGenericRecord() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path d="M4 4h16v16H4zm2 2v3h12V6zm0 5v7h12v-7z" fill="currentColor" />
		</svg>
	);
}

function IconClose() {
	return (
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path
				d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z"
				fill="currentColor"
			/>
		</svg>
	);
}

function getItemIcon(type: RecentItem["type"]) {
	switch (type) {
		case "collection":
			return <IconCollection />;
		case "class":
			return <IconClass />;
		case "object":
			return <IconObject />;
		case "task":
		case "admin-user":
		case "admin-group":
		case "service-account":
			return <IconGenericRecord />;
	}
}

function getItemHref(item: RecentItem): string | null {
	switch (item.type) {
		case "collection":
			return `/collections/${item.id}`;
		case "class":
			return `/classes/${item.id}`;
		case "object":
			if (!item.classId) {
				return null;
			}
			return `/objects/${item.classId}/${item.id}`;
		case "task":
			return `/tasks/${item.id}`;
		case "admin-user":
			return `/admin/users/${item.id}`;
		case "admin-group":
			return `/admin/groups/${item.id}`;
		case "service-account":
			return `/admin/service-accounts/${item.id}`;
		default:
			return null;
	}
}

function formatItemType(type: RecentItem["type"]): string {
	switch (type) {
		case "admin-user":
			return "Admin user";
		case "admin-group":
			return "Admin group";
		case "service-account":
			return "Service account";
		case "collection":
			return "Collection";
		case "class":
			return "Class";
		case "object":
			return "Object";
		case "task":
			return "Task";
	}
}

function formatTimestamp(timestamp: number): string {
	const now = Date.now();
	const diff = now - timestamp;
	const minutes = Math.floor(diff / 60000);
	const hours = Math.floor(diff / 3600000);
	const days = Math.floor(diff / 86400000);

	if (minutes < 1) {
		return "Just now";
	}
	if (minutes < 60) {
		return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
	}
	if (hours < 24) {
		return `${hours} hour${hours === 1 ? "" : "s"} ago`;
	}
	return `${days} day${days === 1 ? "" : "s"} ago`;
}

function getPinItemIcon(type: PinnedItem["type"]) {
	switch (type) {
		case "collection":
			return <IconCollection />;
		case "class":
			return <IconClass />;
		case "object":
			return <IconObject />;
	}
}

function getPinItemHref(item: PinnedItem): string | null {
	switch (item.type) {
		case "collection":
			return `/collections/${item.id}`;
		case "class":
			return `/classes/${item.id}`;
		case "object":
			if (!item.classId) {
				return null;
			}
			return `/objects/${item.classId}/${item.id}`;
		default:
			return null;
	}
}

function getPinItemTooltip(item: PinnedItem): string | undefined {
	if (item.type === "collection") {
		return undefined;
	}
	if (item.type === "class") {
		return item.collectionName;
	}
	return `${item.collectionName} > ${item.className}`;
}

export function QuickAccessPanel() {
	const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
	const [pinnedItems, setPinnedItems] = useState<PinnedItem[]>([]);
	const confirm = useConfirm();

	useEffect(() => {
		setRecentItems(getRecentItems().slice(0, 10));
		setPinnedItems(getPinnedItems());
	}, []);

	async function handleClearRecent() {
		const confirmed = await confirm({
			title: "Clear all recent items?",
			description: "This removes the quick-access history on this device.",
			confirmLabel: "Clear",
			tone: "danger",
		});
		if (!confirmed) {
			return;
		}

		clearRecentItems();
		setRecentItems([]);
	}

	async function handleClearPinned() {
		const confirmed = await confirm({
			title: "Clear all pinned shortcuts?",
			description: "This removes every pinned shortcut from your account.",
			confirmLabel: "Clear",
			tone: "danger",
		});
		if (!confirmed) {
			return;
		}

		clearPinnedItems();
		setPinnedItems([]);
	}

	function handleUnpin(item: PinnedItem) {
		unpinItem(item.type, item.id);
		setPinnedItems(getPinnedItems());
	}

	function handleRemoveRecent(item: RecentItem) {
		removeRecentItem(item.type, item.id);
		setRecentItems(getRecentItems().slice(0, 10));
	}

	return (
		<div className="quick-access-panel card stack">
			<section className="stack">
				<div className="quick-access-header">
					<h2 className="eyebrow">Recent Items</h2>
					{recentItems.length > 0 ? (
						<button
							type="button"
							className="ghost quick-access-clear"
							onClick={handleClearRecent}
						>
							Clear
						</button>
					) : null}
				</div>

				{recentItems.length === 0 ? (
					<div className="quick-access-empty">
						<p className="muted">No recent items yet</p>
						<p className="muted quick-access-empty-subtext">
							Items you view will appear here for quick access
						</p>
					</div>
				) : (
					<ul className="recent-items-list">
						{recentItems.map((item) => {
							const href = getItemHref(item);
							if (!href) {
								return null;
							}

							const resource = parseDestination(href);
							return (
								<li key={`${item.type}-${item.id}`}>
									{resource && (
										<PeekButton resource={resource} name={item.name} />
									)}
									<Link
										href={href}
										prefetch={false}
										className="recent-item-link"
									>
										<span className="recent-item-icon">
											{getItemIcon(item.type)}
										</span>
										<span className="recent-item-content">
											<span className="recent-item-name">{item.name}</span>
											<span className="recent-item-meta">
												{formatItemType(item.type)} •{" "}
												{formatTimestamp(item.timestamp)}
											</span>
										</span>
									</Link>
									<button
										type="button"
										className="ghost icon-button recent-item-remove"
										onClick={() => handleRemoveRecent(item)}
										aria-label={`Remove ${item.name} from recent items`}
									>
										<IconClose />
									</button>
								</li>
							);
						})}
					</ul>
				)}
			</section>

			<section className="stack">
				<div className="quick-access-header">
					<h2 className="eyebrow">Pinned Shortcuts</h2>
					{pinnedItems.length > 0 ? (
						<button
							type="button"
							className="ghost quick-access-clear"
							onClick={handleClearPinned}
						>
							Clear
						</button>
					) : null}
				</div>

				{pinnedItems.length === 0 ? (
					<div className="quick-access-empty">
						<p className="muted">No pinned items yet</p>
						<p className="muted quick-access-empty-subtext">
							Pin your favorite collections, classes, and objects for quick
							access
						</p>
					</div>
				) : (
					<ul className="pinned-shortcuts-list">
						{pinnedItems.map((item) => {
							const href = getPinItemHref(item);
							if (!href) {
								return null;
							}

							const tooltip = getPinItemTooltip(item);
							const key = `${item.type}-${item.id}`;

							const resource = parseDestination(href);
							return (
								<li key={key}>
									{resource && (
										<PeekButton resource={resource} name={item.name} />
									)}
									<Link
										href={href}
										prefetch={false}
										className="pinned-item-link"
										title={tooltip}
									>
										<span className="pinned-item-icon">
											{getPinItemIcon(item.type)}
										</span>
										<span className="pinned-item-content">
											<span className="pinned-item-name">{item.name}</span>
											<span className="pinned-item-meta">
												{formatItemType(item.type)}
											</span>
										</span>
									</Link>
									<button
										type="button"
										className="ghost icon-button pinned-item-unpin"
										onClick={() => handleUnpin(item)}
										aria-label={`Unpin ${item.name}`}
									>
										<IconClose />
									</button>
								</li>
							);
						})}
					</ul>
				)}
			</section>
		</div>
	);
}

import Link from "next/link";
import { sessionCredential } from "@/lib/backend-target";
import { headers } from "next/headers";

import { InventoryDashboard } from "@/components/inventory-dashboard";
import { requireServerSession } from "@/lib/auth/guards";
import { loadProtectedLayoutBootstrap } from "@/lib/auth/protected-layout-bootstrap";
import {
	CORRELATION_ID_HEADER,
	normalizeCorrelationId,
} from "@/lib/correlation";
import { getTotalCollections, tryFetchMetaCounts } from "@/lib/meta";
import { fetchVisibleWorkspaceSummary } from "@/lib/workspace-summary";

export default async function AppPage() {
	const requestHeaders = await headers();
	const correlationId =
		normalizeCorrelationId(requestHeaders.get(CORRELATION_ID_HEADER)) ??
		undefined;
	const session = await requireServerSession();
	const { canViewAdmin, principalId } = await loadProtectedLayoutBootstrap({
		correlationId,
		sid: session.sid,
		token: sessionCredential(session),
	});
	const counts = canViewAdmin
		? await tryFetchMetaCounts(sessionCredential(session), correlationId)
		: null;
	const visibleSummary = canViewAdmin
		? null
		: await fetchVisibleWorkspaceSummary(
				sessionCredential(session),
				correlationId,
			);
	const totalCollections = counts ? getTotalCollections(counts) : null;
	const totalClasses = counts?.total_classes ?? null;
	const totalObjects = counts?.total_objects ?? null;
	const dashboardMetrics = counts
		? [
				{ label: "Collections", href: "/collections", value: totalCollections },
				{ label: "Classes", href: "/classes", value: totalClasses },
				{ label: "Objects", href: "/objects", value: totalObjects },
			]
		: [
				{
					label: "Visible collections",
					href: "/collections",
					value: visibleSummary?.collections ?? null,
				},
				{
					label: "Visible classes",
					href: "/classes",
					value: visibleSummary?.classes ?? null,
				},
				{
					label: "Available tasks",
					href: "/tasks",
					value: visibleSummary?.tasks ?? null,
				},
			].filter((metric) => metric.value !== null);
	return (
		<div className="workspace-dashboard">
			<header className="card workspace-hero">
				<div className="workspace-hero-copy">
					<h2>Welcome back, {session.username ?? "admin"}.</h2>
				</div>
				{dashboardMetrics.length > 0 ? (
					<dl className="workspace-metrics">
						{dashboardMetrics.map((metric) => (
							<div key={metric.label}>
								<dt>
									<Link href={metric.href}>{metric.label}</Link>
								</dt>
								<dd>{metric.value?.toLocaleString()}</dd>
							</div>
						))}
					</dl>
				) : null}
			</header>

			<InventoryDashboard principalId={principalId} />
		</div>
	);
}

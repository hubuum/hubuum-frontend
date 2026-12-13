import Link from "next/link";

const areas = [
	{
		title: "Identity & Access",
		links: [
			["Users", "/admin/users", "Profiles, memberships and tokens"],
			["Groups", "/admin/groups", "Members and access boundaries"],
			[
				"Service accounts",
				"/admin/service-accounts",
				"Automation and scoped tokens",
			],
			[
				"Security",
				"/admin/security",
				"Login protection, settings and access checks",
			],
		],
	},
	{
		title: "Operations",
		links: [
			["Events", "/admin/events", "Delivery health, retries and subscriptions"],
			[
				"Remote targets",
				"/admin/remote-targets",
				"Outbound actions for inventory",
			],
			[
				"Backup & restore",
				"/admin/backups",
				"Create a backup or validate a restore",
			],
			[
				"Background tasks",
				"/tasks?scope=all",
				"All visible tasks and their progress",
			],
		],
	},
	{
		title: "System",
		links: [
			[
				"Configuration",
				"/admin/configuration",
				"Runtime policies and effective settings",
			],
			[
				"Query usage",
				"/classes",
				"Choose a class to inspect workload and declarations",
			],
			["Statistics", "/statistics", "Inventory, database and task counts"],
			["Audit", "/audit", "Changes by actor, entity and time"],
		],
	},
] as const;

export default function AdminLandingPage() {
	return (
		<section className="stack">
			<h1>Administration</h1>
			<div className="admin-directory">
				{areas.map(({ title, links }) => (
					<section key={title}>
						<h2>{title}</h2>
						{links.map(([label, href, description]) => (
							<Link key={href} href={href} prefetch={false}>
								<strong>{label}</strong>
								<span>{description}</span>
							</Link>
						))}
					</section>
				))}
			</div>
		</section>
	);
}

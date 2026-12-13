import { WorkbenchSections } from "@/components/workbench-sections";
import { EffectiveAccessInspector } from "@/components/effective-access-inspector";
import { LoginRateLimits } from "@/components/login-rate-limits";
import { PrincipalSettingsInspector } from "@/components/security-inspectors";
import { requireServerSession } from "@/lib/auth/guards";
export default async function AdminSecurityPage() {
	await requireServerSession();
	return (
		<section className="stack">
			<header>
				<h2>Security</h2>
				<p className="muted">
					Inspect login protection, principal preferences, and inherited access.
				</p>
			</header>
			<WorkbenchSections
				name="Security tools"
				sections={[
					{ label: "Login protection", content: <LoginRateLimits /> },
					{ label: "Settings", content: <PrincipalSettingsInspector /> },
					{ label: "Access", content: <EffectiveAccessInspector /> },
				]}
			/>
		</section>
	);
}

"use client";

import { useState } from "react";
import { AdminPrincipalSettings } from "@/components/admin-principal-settings";
import { EffectiveAccessInspector } from "@/components/effective-access-inspector";
import { SecurityDirectoryField } from "@/components/security-directory-field";
import type { SecurityTarget } from "@/lib/api/security-directory";

export function SecurityInspectors() {
	const [draft, setDraft] = useState<SecurityTarget | null>(null);
	const [selected, setSelected] = useState<SecurityTarget>();
	return (
		<>
			<AdminPrincipalSettings principalId={selected?.id} name={selected?.name}>
				<form
					className="security-inspect"
					onSubmit={(e) => {
						e.preventDefault();
						if (draft) setSelected(draft);
					}}
				>
					<SecurityDirectoryField
						kind="principal"
						value={draft}
						onChange={setDraft}
					/>
					<button type="submit" disabled={!draft}>
						Inspect settings
					</button>
				</form>
			</AdminPrincipalSettings>
			<EffectiveAccessInspector />
		</>
	);
}

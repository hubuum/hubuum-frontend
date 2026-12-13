import type {
	AtmospherePreset,
	ThemePreference,
} from "@/lib/appearance-preferences";

// The same table and selected record make color and type easy to compare.
// Keep the sample independent of the current user's data and overrides.
export function WorkbenchSample({
	atmosphere,
	mode,
}: {
	atmosphere: AtmospherePreset;
	mode: Exclude<ThemePreference, "system">;
}) {
	return (
		<span className="atmosphere-preview" aria-hidden="true">
			<svg
				className="workbench-sample"
				data-atmosphere={atmosphere}
				data-theme={mode}
				viewBox="0 0 200 126"
				focusable="false"
				aria-hidden="true"
				fontSize="9"
				fontWeight="500"
				fill="var(--theme-ink)"
			>
				<rect width="200" height="126" fill="var(--theme-card)" />
				<rect width="200" height="20" fill="var(--theme-nav-bg)" />
				<g fill="var(--theme-nav-ink)">
					<path
						d="M6 7l5-3 5 3v6l-5 3-5-3zM6 7l5 3 5-3M11 10v6"
						fill="none"
						stroke="var(--theme-nav-ink)"
						strokeWidth="1.4"
					/>
					<text
						x="20"
						y="13.5"
						fontSize="11"
						fontWeight="700"
						letterSpacing="-0.5"
					>
						hubuum
					</text>
					<rect x="130" y="4" width="45" height="12" rx="3" opacity=".17" />
					<circle cx="187" cy="10" r="6" opacity=".5" />
				</g>

				<text
					x="7"
					y="35"
					fontFamily="var(--font-display)"
					fontWeight="700"
					fontSize="12"
				>
					Servers
				</text>
				<circle cx="62" cy="31" r="6" fill="var(--theme-accent)" />
				<path
					d="M59 31h6m-3-3v6"
					stroke="var(--theme-accent-contrast)"
					strokeWidth="1.4"
				/>
				<rect
					x="134"
					y="25"
					width="59"
					height="12"
					rx="3"
					fill="var(--theme-field-bg)"
					stroke="var(--theme-line)"
				/>
				<text x="139" y="34" fill="var(--theme-muted)">
					Find…
				</text>

				<rect y="42" width="120" height="16" fill="var(--theme-bg)" />
				<g fill="var(--theme-muted)" fontWeight="600">
					<text x="8" y="53">
						Name
					</text>
					<text x="72" y="53">
						OS
					</text>
					<text x="128" y="53">
						Peek
					</text>
				</g>
				<rect y="58" width="120" height="17" fill="var(--theme-accent-soft)" />
				<path
					d="M0 42h200M0 58h200M0 75h120M0 92h120M0 109h120M120 42v84"
					stroke="var(--theme-line)"
				/>
				<path d="M1.5 58v17" stroke="var(--theme-accent)" strokeWidth="3" />
				{[
					["web-01", "Fedora"],
					["web-02", "Fedora"],
					["db-03", "Debian"],
					["api-01", "Ubuntu"],
				].map(([name, os], i) => (
					<g key={name} transform={`translate(8 ${70 + i * 17})`}>
						<text fontWeight="650">{name}</text>
						<text x="64" fill="var(--theme-accent)">
							{os}
						</text>
					</g>
				))}
				<rect
					x="118"
					y="78"
					width="4"
					height="13"
					rx="2"
					fill="var(--theme-muted)"
				/>
				<text
					x="128"
					y="75"
					fontFamily="var(--font-display)"
					fontWeight="700"
					fontSize="13"
				>
					web-01
				</text>
				<text x="128" y="88" fill="var(--theme-muted)">
					Production
				</text>
				<rect
					x="128"
					y="98"
					width="36"
					height="17"
					rx="3"
					fill="none"
					stroke="var(--theme-line)"
				/>
				<text x="135" y="110" fontWeight="650">
					Open
				</text>
			</svg>
			<span>{mode === "light" ? "Light" : "Dark"}</span>
		</span>
	);
}

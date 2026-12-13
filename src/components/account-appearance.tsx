"use client";

import { useEffect, useState } from "react";

import { WorkbenchSample } from "@/components/workbench-sample";
import {
	ATMOSPHERE_OPTIONS,
	type AtmospherePreset,
	type DensityPreference,
	type FontSizePreference,
	getAtmosphereAccent,
	isDensityPreference,
	isFontSizePreference,
	isThemePreference,
	resolveAtmospherePreset,
	type ThemePreference,
} from "@/lib/appearance-preferences";
import { INVENTORY_LAYOUTS, inventoryLayout } from "@/lib/investigation";
import {
	useHasWorkbenchViews,
	usePortableSetting,
} from "@/lib/use-portable-setting";
import {
	removeUserSetting,
	savedWorkbenchKeys,
	writeDeviceSetting,
	writeUserSetting,
} from "@/lib/user-settings-client";
import {
	DEVICE_SETTING_KEYS,
	PORTABLE_USER_SETTING_KEYS,
} from "@/lib/user-settings-types";
import {
	parseWorkspaceStyle,
	type WorkspaceStyle,
} from "@/lib/workspace-style";

const THEME_OPTIONS: Array<{ value: ThemePreference; label: string }> = [
	{ value: "system", label: "System" },
	{ value: "light", label: "Light" },
	{ value: "dark", label: "Dark" },
];

const DENSITY_OPTIONS: Array<{ value: DensityPreference; label: string }> = [
	{ value: "comfortable", label: "Comfortable" },
	{ value: "compact", label: "Compact" },
	{ value: "dense", label: "Dense" },
];

const FONT_SIZE_OPTIONS: Array<{
	value: FontSizePreference;
	label: string;
}> = [
	{ value: "90", label: "90%" },
	{ value: "100", label: "100%" },
	{ value: "110", label: "110%" },
	{ value: "120", label: "120%" },
];

// The built-in colors vary with system mode as well as atmosphere. Read
// the active CSS tokens so each picker starts at the color it will replace.
function useThemeSwatches() {
	const [swatches, setSwatches] = useState({
		accent: "#3646dc",
		navigation: "#2637b7",
	});
	useEffect(() => {
		const root = document.documentElement;
		const read = () => {
			const tokens = getComputedStyle(root);
			setSwatches({
				accent: tokens.getPropertyValue("--theme-accent").trim(),
				navigation: tokens.getPropertyValue("--theme-nav-bg").trim(),
			});
		};
		read();
		const observer = new MutationObserver(read);
		observer.observe(root, {
			attributeFilter: [
				"data-theme",
				"data-atmosphere",
				"data-personal-accent",
			],
		});
		return () => observer.disconnect();
	}, []);
	return swatches;
}

export function AccountAppearance() {
	const swatches = useThemeSwatches();
	const storedTheme = usePortableSetting(PORTABLE_USER_SETTING_KEYS.theme);
	const storedDensity = usePortableSetting(PORTABLE_USER_SETTING_KEYS.density);
	const storedSize = usePortableSetting(PORTABLE_USER_SETTING_KEYS.fontSize);
	const theme = isThemePreference(storedTheme) ? storedTheme : "system";
	const density = isDensityPreference(storedDensity)
		? storedDensity
		: "compact";
	const fontSize = isFontSizePreference(storedSize) ? storedSize : "100";
	const atmosphere = resolveAtmospherePreset(
		usePortableSetting(PORTABLE_USER_SETTING_KEYS.secondaryAccent),
		usePortableSetting(PORTABLE_USER_SETTING_KEYS.accent),
	);
	const layout = inventoryLayout(
		usePortableSetting(PORTABLE_USER_SETTING_KEYS.inventoryLayout),
	);
	const savedViews = useHasWorkbenchViews();
	const style = parseWorkspaceStyle(
		usePortableSetting(PORTABLE_USER_SETTING_KEYS.workspaceStyle),
	);
	function customize(changes: WorkspaceStyle) {
		writeUserSetting(
			PORTABLE_USER_SETTING_KEYS.workspaceStyle,
			JSON.stringify({ ...style, ...changes }),
		);
	}

	function selectAtmosphere(value: AtmospherePreset) {
		const accent = getAtmosphereAccent(value);
		writeUserSetting(PORTABLE_USER_SETTING_KEYS.accent, accent);
		writeUserSetting(PORTABLE_USER_SETTING_KEYS.secondaryAccent, accent);
		writeDeviceSetting(DEVICE_SETTING_KEYS.loginAccent, accent);
		writeDeviceSetting(DEVICE_SETTING_KEYS.loginSecondaryAccent, accent);
	}

	return (
		<div className="appearance-grid">
			<section className="card stack appearance-card">
				<div>
					<h3>Theme</h3>
					<p className="muted">
						Choose how the workspace follows your display.
					</p>
				</div>
				<fieldset className="segmented-options">
					<legend className="sr-only">Theme</legend>
					{THEME_OPTIONS.map((option) => (
						<button
							key={option.value}
							type="button"
							className={`ghost ${theme === option.value ? "is-selected" : ""}`}
							onClick={() =>
								writeUserSetting(PORTABLE_USER_SETTING_KEYS.theme, option.value)
							}
							aria-pressed={theme === option.value}
						>
							{option.label}
						</button>
					))}
				</fieldset>
			</section>

			<section className="card stack appearance-card">
				<div>
					<h3>Density</h3>
					<p className="muted">
						Control row and panel spacing across data-heavy views.
					</p>
				</div>
				<fieldset className="segmented-options">
					<legend className="sr-only">Density</legend>
					{DENSITY_OPTIONS.map((option) => (
						<button
							key={option.value}
							type="button"
							className={`ghost ${density === option.value ? "is-selected" : ""}`}
							onClick={() =>
								writeUserSetting(
									PORTABLE_USER_SETTING_KEYS.density,
									option.value,
								)
							}
							aria-pressed={density === option.value}
						>
							{option.label}
						</button>
					))}
				</fieldset>
			</section>

			<section className="card stack appearance-card">
				<div>
					<h3>Text size</h3>
					<p className="muted">
						Scale text and proportional controls across the console.
					</p>
				</div>
				<fieldset className="segmented-options">
					<legend className="sr-only">Text size</legend>
					{FONT_SIZE_OPTIONS.map((option) => (
						<button
							key={option.value}
							type="button"
							className={`ghost ${fontSize === option.value ? "is-selected" : ""}`}
							onClick={() =>
								writeUserSetting(
									PORTABLE_USER_SETTING_KEYS.fontSize,
									option.value,
								)
							}
							aria-pressed={fontSize === option.value}
						>
							{option.label}
						</button>
					))}
				</fieldset>
			</section>

			<section className="card stack appearance-card">
				<div>
					<h3>Inventory layout</h3>
					<p className="muted">
						Objects, Classes and Collections start here. Each remembers your
						last choice. Links can specify a layout.
					</p>
				</div>
				<fieldset className="segmented-options">
					<legend className="sr-only">Default inventory layout</legend>
					{INVENTORY_LAYOUTS.map((value) => (
						<button
							key={value}
							type="button"
							aria-pressed={layout === value}
							className={`ghost ${layout === value ? "is-selected" : ""}`}
							onClick={() =>
								writeUserSetting(
									PORTABLE_USER_SETTING_KEYS.inventoryLayout,
									value,
								)
							}
						>
							{value[0].toUpperCase() + value.slice(1)}
						</button>
					))}
				</fieldset>
				<p className="muted">
					Drag a divider to resize panes in a view. Double-click it to restore
					the default split.
				</p>
				<div>
					<button
						type="button"
						className="ghost"
						disabled={!savedViews}
						onClick={() => {
							for (const key of savedWorkbenchKeys()) removeUserSetting(key);
						}}
					>
						Reset all view layouts
					</button>
				</div>
			</section>

			<section className="card stack appearance-card appearance-card--wide">
				<div>
					<h3>Workspace atmosphere</h3>
					<p className="muted">
						Previews show each palette’s default colors. Switching palettes
						keeps your mode, layout and personal touches.
					</p>
				</div>
				<fieldset className="appearance-atmosphere-fieldset">
					<legend className="sr-only">Atmosphere</legend>
					<div className="atmosphere-options">
						{ATMOSPHERE_OPTIONS.map((option) => (
							<button
								key={option.value}
								type="button"
								className={`atmosphere-option ${atmosphere === option.value ? "is-selected" : ""}`}
								aria-label={option.label}
								aria-description={option.description}
								onClick={() => selectAtmosphere(option.value)}
								aria-pressed={atmosphere === option.value}
							>
								<span className="atmosphere-option-name">
									<strong>{option.label}</strong>
									<small className="atmosphere-colors">{option.palette}</small>
									{atmosphere === option.value && (
										<svg
											className="atmosphere-check"
											viewBox="0 0 16 16"
											aria-hidden="true"
											width="16"
											height="16"
										>
											<circle cx="8" cy="8" r="8" fill="var(--accent)" />
											<path
												d="m4 8 2.5 2.5L12 5"
												fill="none"
												stroke="var(--accent-contrast)"
												strokeWidth="1.8"
											/>
										</svg>
									)}
								</span>
								<WorkbenchSample atmosphere={option.value} mode="light" />
								<WorkbenchSample atmosphere={option.value} mode="dark" />
							</button>
						))}
					</div>
				</fieldset>
			</section>
			<section className="card stack appearance-card appearance-card--wide">
				<div>
					<h3>Personal touches</h3>
					<p className="muted">
						These choices follow you across themes. Colors adjust for contrast
						in light and dark mode.
					</p>
				</div>
				<div className="personal-settings">
					{(["accent", "navigation"] as const).map((key) => (
						<div key={key} className="personal-color">
							<label>
								{key === "accent" ? "Action color" : "Navigation color"}
								<input
									type="color"
									value={style[key] ?? swatches[key]}
									onChange={(event) => customize({ [key]: event.target.value })}
								/>
							</label>
							{style[key] ? (
								<button
									type="button"
									className="ghost"
									aria-label={`Reset ${key} color`}
									onClick={() => customize({ [key]: undefined })}
								>
									Reset {style[key]}
								</button>
							) : (
								<span className="muted">Theme default</span>
							)}
						</div>
					))}
					<label>
						Headings
						<select
							value={style.headings ?? ""}
							onChange={(event) => {
								const value = event.target.value;
								customize({
									headings:
										value === "serif" || value === "sans" ? value : undefined,
								});
							}}
						>
							<option value="">Theme default</option>
							<option value="sans">Space Grotesk</option>
							<option value="serif">Fraunces</option>
						</select>
					</label>
					<label>
						Corner radius · {style.radius ?? 6}px
						<input
							type="range"
							min="0"
							max="16"
							value={style.radius ?? 6}
							onChange={(event) =>
								customize({ radius: event.target.valueAsNumber })
							}
						/>
					</label>
					<label>
						Peek width · {style.peekWidth ?? 32}%
						<input
							type="range"
							min="26"
							max="48"
							value={style.peekWidth ?? 32}
							onChange={(event) =>
								customize({ peekWidth: event.target.valueAsNumber })
							}
						/>
					</label>
					<label>
						<input
							type="checkbox"
							checked={!!style.striped}
							onChange={(event) => customize({ striped: event.target.checked })}
						/>
						Alternate row shading
					</label>
				</div>
				<div>
					<button
						type="button"
						className="ghost"
						onClick={() =>
							removeUserSetting(PORTABLE_USER_SETTING_KEYS.workspaceStyle)
						}
					>
						Reset personal touches
					</button>
				</div>
			</section>
		</div>
	);
}

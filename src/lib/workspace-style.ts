export type WorkspaceStyle = {
	accent?: string;
	navigation?: string;
	headings?: "sans" | "serif";
	radius?: number;
	peekWidth?: number;
	striped?: boolean;
};

export function parseWorkspaceStyle(raw: string | null): WorkspaceStyle {
	if (!raw) return {};
	try {
		const value: unknown = JSON.parse(raw);
		if (!value || typeof value !== "object" || Array.isArray(value)) return {};
		const input = value as Record<string, unknown>;
		const style: WorkspaceStyle = {};
		for (const key of ["accent", "navigation"] as const) {
			const color = input[key];
			if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) {
				style[key] = color.toLowerCase();
			}
		}
		if (input.headings === "sans" || input.headings === "serif")
			style.headings = input.headings;
		for (const [key, min, max] of [
			["radius", 0, 16],
			["peekWidth", 26, 48],
		] as const) {
			const n = input[key];
			if (typeof n === "number" && Number.isInteger(n) && n >= min && n <= max)
				style[key] = n;
		}
		if (input.striped === true) style.striped = true;
		return style;
	} catch {
		return {};
	}
}

// Constrain custom colors to the same range as the built-in action colors.
// Preserve the requested hue and move toward black or white only as needed.
export function readableTint(
	hex: string,
	mode: "light" | "dark" | "navigation",
) {
	const rgb = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
	const brighten = mode === "dark";
	for (let percent = 0; percent <= 100; percent += 2) {
		const mixed = rgb.map((n) =>
			Math.round(n + (((brighten ? 255 : 0) - n) * percent) / 100),
		);
		const [r, g, b] = mixed.map((n) => {
			const v = n / 255;
			return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
		});
		const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
		if (
			brighten
				? luminance >= 0.46
				: luminance <= (mode === "navigation" ? 0.095 : 0.115)
		) {
			return `#${mixed.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
		}
	}
	return brighten ? "#ffffff" : "#000000";
}

export function applyWorkspaceStyle(root: HTMLElement, style: WorkspaceStyle) {
	const tokens = {
		"--personal-light": style.accent && readableTint(style.accent, "light"),
		"--personal-dark": style.accent && readableTint(style.accent, "dark"),
		"--personal-nav":
			style.navigation && readableTint(style.navigation, "navigation"),
		"--personal-radius":
			style.radius === undefined ? undefined : `${style.radius}px`,
		"--personal-peek": style.peekWidth && `${style.peekWidth}vw`,
	};
	for (const [key, value] of Object.entries(tokens)) {
		if (value) root.style.setProperty(key, value);
		else root.style.removeProperty(key);
	}
	root.toggleAttribute("data-personal-accent", !!style.accent);
	root.toggleAttribute("data-striped", !!style.striped);
	if (style.headings) root.dataset.headings = style.headings;
	else delete root.dataset.headings;
}

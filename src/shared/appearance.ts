/**
 * Appearance: Light / Dark / System and an accent colour, saved on this PC in a small JSON
 * file in userData (src/main/services/appearance.ts). Applied as <html data-mode data-accent>
 * by the preload before the first paint, so there is no white flash in dark mode.
 */
export type Mode = "light" | "dark" | "system";
export type Accent = "crimson" | "ocean" | "emerald" | "violet" | "amber";

export const MODES: { key: Mode; label: string }[] = [
  { key: "light", label: "Light" },
  { key: "dark", label: "Dark" },
  { key: "system", label: "System" },
];

/** Swatch colours as shown in the picker (the light-mode accent). */
export const ACCENTS: { key: Accent; label: string; swatch: string }[] = [
  { key: "crimson", label: "Crimson", swatch: "#d81f3c" },
  { key: "ocean", label: "Ocean", swatch: "#1f6fd1" },
  { key: "emerald", label: "Emerald", swatch: "#0f7a5a" },
  { key: "violet", label: "Violet", swatch: "#6d45d9" },
  { key: "amber", label: "Amber", swatch: "#b45309" },
];

export type Appearance = { mode: Mode; accent: Accent };
export const DEFAULT_APPEARANCE: Appearance = { mode: "light", accent: "crimson" };

/** Page background per resolved mode: also the window's backgroundColor, so no flash. */
export const PAGE_BG = { light: "#f6f6f8", dark: "#050303" } as const;

/** Keeps only known values; anything else falls back to the default. */
export function cleanAppearance(v: unknown): Appearance {
  const o = (v ?? {}) as Partial<Appearance>;
  return {
    mode: MODES.some((m) => m.key === o.mode) ? o.mode! : DEFAULT_APPEARANCE.mode,
    accent: ACCENTS.some((a) => a.key === o.accent) ? o.accent! : DEFAULT_APPEARANCE.accent,
  };
}

/** Sets the <html> attributes the CSS reads. */
export function applyAppearanceAttrs(root: HTMLElement, a: Appearance, dark: boolean) {
  root.dataset.mode = dark ? "dark" : "light";
  root.dataset.modePref = a.mode;
  if (a.accent === "crimson") delete root.dataset.accent;
  else root.dataset.accent = a.accent;
}

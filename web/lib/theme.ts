"use client";
/** Themes: an accent colour plus an animated background you can give to parts of the app.
 *  Everything is CSS: the background is a ::before layer behind each chosen element, so content never moves. */

export type Accent = "indigo" | "slate" | "teal" | "emerald" | "sky" | "violet" | "rose" | "amber" | "cyan" | "fuchsia" | "lime";
export type Fx = "none" | "aurora" | "mesh" | "grid" | "dots" | "waves" | "stars" | "beams" | "topo" | "grain"
  | "orbs" | "rain" | "ripple" | "snow" | "hex" | "scan" | "prism" | "confetti";
export type Target = "page" | "rail" | "top" | "cards";
export type Mode = "light" | "dark" | "system";
export type Theme = { name?: string; accent: Accent; fx: Fx; targets: Target[]; speed: "slow" | "normal" | "fast"; strength: number; mode?: Mode };

export const ACCENTS: Record<Accent, { name: string; acc: string; h: string; s: string; b: string }> = {
  indigo: { name: "Indigo", acc: "#4F46E5", h: "#4338CA", s: "#EEF2FF", b: "#C7D2FE" },
  slate: { name: "Slate", acc: "#475569", h: "#334155", s: "#F1F5F9", b: "#CBD5E1" },
  teal: { name: "Teal", acc: "#0F766E", h: "#115E59", s: "#F0FDFA", b: "#99F6E4" },
  emerald: { name: "Emerald", acc: "#047857", h: "#065F46", s: "#ECFDF5", b: "#A7F3D0" },
  sky: { name: "Sky", acc: "#0369A1", h: "#075985", s: "#F0F9FF", b: "#BAE6FD" },
  violet: { name: "Violet", acc: "#6D28D9", h: "#5B21B6", s: "#F5F3FF", b: "#DDD6FE" },
  rose: { name: "Rose", acc: "#BE123C", h: "#9F1239", s: "#FFF1F2", b: "#FECDD3" },
  amber: { name: "Amber", acc: "#B45309", h: "#92400E", s: "#FFFBEB", b: "#FDE68A" },
  cyan: { name: "Cyan", acc: "#0E7490", h: "#155E75", s: "#ECFEFF", b: "#A5F3FC" },
  fuchsia: { name: "Fuchsia", acc: "#A21CAF", h: "#86198F", s: "#FDF4FF", b: "#F5D0FE" },
  lime: { name: "Lime", acc: "#4D7C0F", h: "#3F6212", s: "#F7FEE7", b: "#D9F99D" },
};
/** In dark mode the accent is lifted so it reads on charcoal. */
export const DARK_ACC: Record<Accent, string> = { indigo: "#818CF8", slate: "#94A3B8", teal: "#2DD4BF", emerald: "#34D399", sky: "#38BDF8", violet: "#A78BFA",
  rose: "#FB7185", amber: "#FBBF24", cyan: "#22D3EE", fuchsia: "#E879F9", lime: "#A3E635" };
export const MODES: { id: Mode; name: string }[] = [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }, { id: "system", name: "Match system" }];

export const FX: { id: Fx; name: string; note: string }[] = [
  { id: "none", name: "None", note: "Plain, no motion" },
  { id: "aurora", name: "Aurora", note: "Soft colour drifting slowly" },
  { id: "mesh", name: "Mesh", note: "A gradient that turns" },
  { id: "grid", name: "Blueprint", note: "A faint grid sliding by" },
  { id: "dots", name: "Dot field", note: "Dots drifting on a diagonal" },
  { id: "waves", name: "Waves", note: "Fine lines rolling sideways" },
  { id: "stars", name: "Stars", note: "Specks that twinkle" },
  { id: "beams", name: "Beams", note: "Light sweeping across" },
  { id: "topo", name: "Contours", note: "Map lines breathing" },
  { id: "grain", name: "Paper", note: "Grain with a slow sheen" },
  { id: "orbs", name: "Bubbles", note: "Soft orbs floating up" },
  { id: "rain", name: "Rain", note: "Fine streaks falling" },
  { id: "ripple", name: "Ripples", note: "Rings spreading out" },
  { id: "snow", name: "Snowfall", note: "Flakes drifting down" },
  { id: "hex", name: "Hive", note: "A honeycomb that pulses" },
  { id: "scan", name: "Radar", note: "A slow scanning sweep" },
  { id: "prism", name: "Prism", note: "Colours shifting through" },
  { id: "confetti", name: "Confetti", note: "Bits of colour tumbling" },
];
export const TARGETS: { id: Target; name: string }[] = [
  { id: "page", name: "Page background" }, { id: "rail", name: "Sidebar" }, { id: "top", name: "Top bar" }, { id: "cards", name: "Cards" },
];

/** Ready-made combinations. */
export const PRESETS: Theme[] = [
  { name: "Classic", accent: "indigo", fx: "none", targets: [], speed: "normal", strength: .6 },
  { name: "Northern lights", accent: "violet", fx: "aurora", targets: ["page", "rail"], speed: "slow", strength: .7 },
  { name: "Blueprint", accent: "sky", fx: "grid", targets: ["page"], speed: "normal", strength: .6 },
  { name: "Lagoon", accent: "teal", fx: "waves", targets: ["page", "top"], speed: "slow", strength: .6 },
  { name: "Night shift", accent: "slate", fx: "stars", targets: ["page", "rail"], speed: "normal", strength: .7 },
  { name: "Studio light", accent: "amber", fx: "beams", targets: ["page", "cards"], speed: "slow", strength: .5 },
  { name: "Field notes", accent: "emerald", fx: "topo", targets: ["page"], speed: "slow", strength: .6 },
  { name: "Gallery", accent: "rose", fx: "mesh", targets: ["rail", "top"], speed: "slow", strength: .6 },
  { name: "Paper", accent: "slate", fx: "grain", targets: ["page", "rail", "top"], speed: "slow", strength: .7 },
  { name: "Confetti grid", accent: "indigo", fx: "dots", targets: ["page", "cards"], speed: "normal", strength: .5 },
  { name: "Bubbles", accent: "teal", fx: "orbs", targets: ["page"], speed: "slow", strength: .6 },
  { name: "Snowfall", accent: "sky", fx: "snow", targets: ["page", "rail"], speed: "slow", strength: .7 },
  { name: "Hive", accent: "amber", fx: "hex", targets: ["page"], speed: "normal", strength: .55 },
  { name: "Prism", accent: "fuchsia", fx: "prism", targets: ["page", "top"], speed: "slow", strength: .5 },
  { name: "Party", accent: "rose", fx: "confetti", targets: ["page"], speed: "normal", strength: .6 },
  { name: "Ripple", accent: "cyan", fx: "ripple", targets: ["page", "cards"], speed: "slow", strength: .55 },
  { name: "Midnight", accent: "indigo", fx: "stars", targets: ["page", "rail"], speed: "slow", strength: .8, mode: "dark" },
  { name: "Deep sea", accent: "cyan", fx: "ripple", targets: ["page"], speed: "slow", strength: .6, mode: "dark" },
  { name: "Neon rain", accent: "fuchsia", fx: "rain", targets: ["page", "top"], speed: "normal", strength: .6, mode: "dark" },
  { name: "Radar", accent: "lime", fx: "scan", targets: ["page"], speed: "slow", strength: .6, mode: "dark" },
];
export const DEFAULT_THEME: Theme = PRESETS[0];

export function normalizeTheme(t: unknown): Theme {
  const x = (t ?? {}) as Partial<Theme>;
  return {
    name: typeof x.name === "string" ? x.name.slice(0, 40) : undefined,
    accent: x.accent && x.accent in ACCENTS ? x.accent : DEFAULT_THEME.accent,
    fx: FX.some((f) => f.id === x.fx) ? x.fx! : "none",
    targets: Array.isArray(x.targets) ? x.targets.filter((g): g is Target => TARGETS.some((t) => t.id === g)) : [],
    speed: x.speed === "slow" || x.speed === "fast" ? x.speed : "normal",
    strength: typeof x.strength === "number" ? Math.min(1, Math.max(.15, x.strength)) : .6,
    mode: x.mode === "dark" || x.mode === "system" ? x.mode : "light",
  };
}

/** Put a theme on the page: CSS variables for the accent, data attributes the CSS keys the backgrounds on. */
export const isDark = (m: Mode | undefined) => m === "dark" || (m === "system" && typeof matchMedia !== "undefined" && matchMedia("(prefers-color-scheme: dark)").matches);
export function applyTheme(t: Theme, root: HTMLElement = document.documentElement) {
  const a = ACCENTS[t.accent], dark = isDark(t.mode);
  root.dataset.mode = dark ? "dark" : "light";
  root.style.colorScheme = dark ? "dark" : "light";
  if (dark) {
    const acc = DARK_ACC[t.accent];
    root.style.setProperty("--acc", acc); root.style.setProperty("--acc-h", a.b);
    root.style.setProperty("--acc-s", `color-mix(in srgb, ${acc} 16%, #1C1F26)`); root.style.setProperty("--acc-b", `color-mix(in srgb, ${acc} 42%, #1C1F26)`);
  } else {
    root.style.setProperty("--acc", a.acc); root.style.setProperty("--acc-h", a.h);
    root.style.setProperty("--acc-s", a.s); root.style.setProperty("--acc-b", a.b);
  }
  // The desktop app colours its title bar from this.
  let meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
  if (!meta) { meta = document.createElement("meta"); meta.name = "theme-color"; document.head.appendChild(meta); }
  meta.content = dark ? "#1C1F26" : "#FFFFFF";
  root.style.setProperty("--fx-strength", String(t.strength));
  root.style.setProperty("--fx-speed", t.speed === "slow" ? "1.7" : t.speed === "fast" ? ".55" : "1");
  root.dataset.fx = t.fx;
  for (const g of TARGETS) root.classList.toggle(`fx-${g.id}`, t.fx !== "none" && t.targets.includes(g.id));
}

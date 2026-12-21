"use client";
/** Themes: an accent colour plus an animated background you can give to parts of the app.
 *  Everything is CSS: the background is a ::before layer behind each chosen element, so content never moves. */

export type Accent = "indigo" | "slate" | "teal" | "emerald" | "sky" | "violet" | "rose" | "amber";
export type Fx = "none" | "aurora" | "mesh" | "grid" | "dots" | "waves" | "stars" | "beams" | "topo" | "grain";
export type Target = "page" | "rail" | "top" | "cards";
export type Theme = { name?: string; accent: Accent; fx: Fx; targets: Target[]; speed: "slow" | "normal" | "fast"; strength: number };

export const ACCENTS: Record<Accent, { name: string; acc: string; h: string; s: string; b: string }> = {
  indigo: { name: "Indigo", acc: "#4F46E5", h: "#4338CA", s: "#EEF2FF", b: "#C7D2FE" },
  slate: { name: "Slate", acc: "#475569", h: "#334155", s: "#F1F5F9", b: "#CBD5E1" },
  teal: { name: "Teal", acc: "#0F766E", h: "#115E59", s: "#F0FDFA", b: "#99F6E4" },
  emerald: { name: "Emerald", acc: "#047857", h: "#065F46", s: "#ECFDF5", b: "#A7F3D0" },
  sky: { name: "Sky", acc: "#0369A1", h: "#075985", s: "#F0F9FF", b: "#BAE6FD" },
  violet: { name: "Violet", acc: "#6D28D9", h: "#5B21B6", s: "#F5F3FF", b: "#DDD6FE" },
  rose: { name: "Rose", acc: "#BE123C", h: "#9F1239", s: "#FFF1F2", b: "#FECDD3" },
  amber: { name: "Amber", acc: "#B45309", h: "#92400E", s: "#FFFBEB", b: "#FDE68A" },
};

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
  };
}

/** Put a theme on the page: CSS variables for the accent, data attributes the CSS keys the backgrounds on. */
export function applyTheme(t: Theme, root: HTMLElement = document.documentElement) {
  const a = ACCENTS[t.accent];
  root.style.setProperty("--acc", a.acc); root.style.setProperty("--acc-h", a.h);
  root.style.setProperty("--acc-s", a.s); root.style.setProperty("--acc-b", a.b);
  root.style.setProperty("--fx-strength", String(t.strength));
  root.style.setProperty("--fx-speed", t.speed === "slow" ? "1.7" : t.speed === "fast" ? ".55" : "1");
  root.dataset.fx = t.fx;
  for (const g of TARGETS) root.classList.toggle(`fx-${g.id}`, t.fx !== "none" && t.targets.includes(g.id));
}

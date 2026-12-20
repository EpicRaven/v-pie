"use client";
import type { ReactNode } from "react";

const TINT: Record<string, [string, string]> = {
  atlas: ["#EEF0FF", "#4F46E5"], pixel: ["#FDF0F6", "#BE185D"], forge: ["#FFF3EA", "#C2410C"], sentinel: ["#ECFDF3", "#15803D"],
  scribe: ["#FEF9E7", "#A16207"], hook: ["#E9F9FB", "#0E7490"], plug: ["#EEF5FF", "#1D4ED8"], ledger: ["#F4F1FF", "#6D28D9"],
  you: ["#F2F4F8", "#5B6475"],
};
const NAMES: Record<string, string> = { atlas: "Atlas", pixel: "Pixel", forge: "Forge", sentinel: "Sentinel", scribe: "Scribe", hook: "Hook", plug: "Plug", ledger: "Ledger", you: "You" };
export const nameOf = (id: string) => NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1);

export function Avatar({ id, size = "", live = false }: { id: string; size?: "" | "sm" | "lg"; live?: boolean }) {
  const [bg, fg] = TINT[id] ?? ["#F2F4F8", "#5B6475"];
  return <div className={`av ${size} ${id === "you" ? "human" : ""}`} style={{ background: bg, color: fg }} title={nameOf(id)}>
    {nameOf(id).charAt(0)}{live && <span className="live" />}</div>;
}

/** Render @mentions as tags. */
export function Rich({ text }: { text: string }): ReactNode {
  return text.split(/(@[A-Za-z][\w-]*)/g).map((p, i) =>
    p.startsWith("@") ? <span key={i} className={`tag ${p.toLowerCase() === "@you" ? "you" : ""}`}>{p}</span>
    : p.split(/(`[^`]+`)/g).map((q, j) => q.startsWith("`") ? <code key={`${i}-${j}`} className="mono">{q.slice(1, -1)}</code> : q));
}

export function ago(ts: number) {
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`;
}

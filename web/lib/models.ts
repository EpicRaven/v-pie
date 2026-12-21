"use client";
import { useEffect, useState } from "react";

/** A model as /api/models returns it. Prices are USD per million tokens; anything a provider didn't report is undefined. */
export type ModelInfo = {
  id: string; provider: string; providerLabel: string; displayName: string; maxInputTokens: number | null; fetchedAt?: number;
  priceIn?: number; priceOut?: number; free?: boolean; tools?: boolean; vision?: boolean; reasoning?: boolean;
  maxOutput?: number; created?: number; owner?: string; description?: string;
};

export type Caps = "free" | "tools" | "vision" | "reasoning" | "long" | "pinned" | "inuse";
export type Sort = "relevance" | "name" | "cheapest" | "priciest" | "context" | "newest";
export type ModelFilter = { q: string; provider: string; owner: string; caps: Caps[]; maxPrice: number | null; sort: Sort };
export const emptyFilter: ModelFilter = { q: "", provider: "", owner: "", caps: [], maxPrice: null, sort: "relevance" };

export const CAP_LABEL: Record<Caps, string> = { pinned: "★ Pinned", inuse: "In use", free: "Free", tools: "Tool use", vision: "Images", reasoning: "Reasoning", long: "128k+ context" };

/** The bit after the provider prefix: "key_x:openai/gpt-5" → "openai/gpt-5". */
export const bareId = (id: string) => id.replace(/^key_[^:]+:/, "");
export const avgPrice = (m: ModelInfo) => m.priceIn === undefined || m.priceOut === undefined ? undefined : (m.priceIn * 3 + m.priceOut) / 4;
export const fmtPrice = (v?: number) => v === undefined ? "—" : v === 0 ? "free" : v < 0.01 ? `$${v.toFixed(3)}` : `$${v < 10 ? v.toFixed(2) : v.toFixed(0)}`;
export const fmtCtx = (n?: number | null) => !n ? "—" : n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1000)}k`;

/** Score a model against the search words: every word must appear somewhere; earlier/denser matches rank higher. */
function score(m: ModelInfo, words: string[]): number {
  if (!words.length) return 1;
  const hay = `${bareId(m.id)} ${m.displayName} ${m.providerLabel} ${m.owner ?? ""}`.toLowerCase();
  const name = `${bareId(m.id)} ${m.displayName}`.toLowerCase();
  let s = 0;
  for (const w of words) {
    const i = hay.indexOf(w);
    if (i < 0) return 0;
    s += name.includes(w) ? 3 : 1;
    if (new RegExp(`(^|[\\s/:._-])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(name)) s += 2;
  }
  return s;
}

export function applyFilter(models: ModelInfo[], f: ModelFilter, ctx: { pinned: Set<string>; inUse: Set<string> }) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const has = (c: Caps) => f.caps.includes(c);
  const rows = models
    .filter((m) => (!f.provider || m.provider === f.provider) && (!f.owner || (m.owner ?? "") === f.owner))
    .filter((m) => (!has("free") || m.free || m.priceIn === 0) && (!has("tools") || m.tools) && (!has("vision") || m.vision)
      && (!has("reasoning") || m.reasoning) && (!has("long") || (m.maxInputTokens ?? 0) >= 128_000)
      && (!has("pinned") || ctx.pinned.has(m.id)) && (!has("inuse") || ctx.inUse.has(m.id)))
    .filter((m) => f.maxPrice === null || (avgPrice(m) ?? Infinity) <= f.maxPrice)
    .map((m) => ({ m, s: score(m, words) })).filter((x) => x.s > 0);
  const by: Record<Sort, (a: ModelInfo, b: ModelInfo) => number> = {
    relevance: () => 0,
    name: (a, b) => bareId(a.id).localeCompare(bareId(b.id)),
    cheapest: (a, b) => (avgPrice(a) ?? Infinity) - (avgPrice(b) ?? Infinity),
    priciest: (a, b) => (avgPrice(b) ?? -1) - (avgPrice(a) ?? -1),
    context: (a, b) => (b.maxInputTokens ?? 0) - (a.maxInputTokens ?? 0),
    newest: (a, b) => (b.created ?? 0) - (a.created ?? 0),
  };
  rows.sort((a, b) => f.sort === "relevance"
    ? (b.s - a.s) || (+ctx.pinned.has(b.m.id) - +ctx.pinned.has(a.m.id)) || bareId(a.m.id).localeCompare(bareId(b.m.id))
    : by[f.sort](a.m, b.m) || bareId(a.m.id).localeCompare(bareId(b.m.id)));
  return rows.map((x) => x.m);
}

/** Pinned models, kept in this browser. */
const PIN_KEY = "vpie.pinnedModels";
export function usePins() {
  const [pins, setPins] = useState<Set<string>>(new Set());
  useEffect(() => {
    try { setPins(new Set(JSON.parse(localStorage.getItem(PIN_KEY) ?? "[]"))); } catch { /* ignore */ }
    const on = (e: StorageEvent) => { if (e.key === PIN_KEY) try { setPins(new Set(JSON.parse(e.newValue ?? "[]"))); } catch { /* ignore */ } };
    const local = () => { try { setPins(new Set(JSON.parse(localStorage.getItem(PIN_KEY) ?? "[]"))); } catch { /* ignore */ } };
    window.addEventListener("storage", on); window.addEventListener("vpie-pins", local);
    return () => { window.removeEventListener("storage", on); window.removeEventListener("vpie-pins", local); };
  }, []);
  const toggle = (id: string) => {
    const next = new Set(pins); next.has(id) ? next.delete(id) : next.add(id);
    localStorage.setItem(PIN_KEY, JSON.stringify([...next])); setPins(next); window.dispatchEvent(new Event("vpie-pins"));
  };
  return { pins, toggle };
}

/** Saved filters ("views"), kept in this browser. */
const VIEW_KEY = "vpie.modelViews";
export type SavedView = { name: string; filter: ModelFilter };
export function useViews() {
  const [views, setViews] = useState<SavedView[]>([]);
  useEffect(() => { try { setViews(JSON.parse(localStorage.getItem(VIEW_KEY) ?? "[]")); } catch { /* ignore */ } }, []);
  const save = (v: SavedView[]) => { setViews(v); localStorage.setItem(VIEW_KEY, JSON.stringify(v)); };
  return { views, add: (name: string, filter: ModelFilter) => save([...views.filter((x) => x.name !== name), { name, filter }]),
    remove: (name: string) => save(views.filter((x) => x.name !== name)) };
}

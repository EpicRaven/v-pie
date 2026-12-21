"use client";
import { installDisplay } from "./display";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, del, type Agent, type Squad } from "./api";
import { useEvents } from "./live";
import { applyTheme, normalizeTheme, type Theme } from "./theme";

export type Profile = { name: string; title: string };
export type Mood = "neutral" | "cheerful" | "calm" | "focused" | "playful" | "dry" | "warm";
export type Persona = { mood: Mood; emoji: "off" | "some" | "lots"; signature?: string };
export type Appearance = { profile: Profile; avatars: Record<string, unknown>; theme: Theme; themes: Theme[]; personas: Record<string, Persona> };

interface Ctx {
  squads: Squad[]; squadId: string | null; deleteSquad: (s: Squad) => Promise<boolean>; setSquadId: (id: string | null) => void; squad: Squad | null;
  agents: Agent[]; agentMap: Record<string, Agent>; reloadAgents: () => void;
  mode: string; pendingInbox: number; pendingConnections: number; spent: number; budget: number;
  toast: (msg: string) => void;
  look: Appearance; reloadLook: () => void; previewTheme: (t: Theme | null) => void;
  /** The agent whose panel (activity + actions) is open, if any. */
  agentPanel: string | null; openAgent: (id: string | null) => void;
}
const C = createContext<Ctx>(null as any);
export const useStore = () => useContext(C);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [squads, setSquads] = useState<Squad[]>([]);
  const [squadId, setSquadIdState] = useState<string | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [mode, setMode] = useState("…");
  const [inbox, setInbox] = useState<{ kind: string }[]>([]);
  const [spent, setSpent] = useState(0);
  const [budget, setBudget] = useState(20);
  const [msg, setMsg] = useState<string | null>(null);
  const [look, setLook] = useState<Appearance>({ profile: { name: "You", title: "Owner" }, avatars: {}, theme: normalizeTheme(null), themes: [], personas: {} });
  const [agentPanel, openAgent] = useState<string | null>(null);
  const [preview, setPreview] = useState<Theme | null>(null);
  const reloadLook = useCallback(() => api<{ profile: Profile; avatars: Record<string, unknown>; theme: unknown; themes?: unknown[]; personas?: Record<string, Persona> }>("/api/appearance")
    .then((a) => setLook({ profile: a.profile, avatars: a.avatars ?? {}, theme: normalizeTheme(a.theme), themes: (a.themes ?? []).map(normalizeTheme), personas: a.personas ?? {} })).catch(() => {}), []);
  useEffect(() => { reloadLook(); }, [reloadLook]);
  useEffect(() => installDisplay(), []); // window zoom + text size, and Ctrl +/−/0
  // The theme is applied to <html>; a preview from the theme editor wins until it's saved or cancelled.
  useEffect(() => {
    const t = preview ?? look.theme; applyTheme(t);
    if (t.mode !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)"), on = () => applyTheme(t);
    mq.addEventListener("change", on); return () => mq.removeEventListener("change", on);
  }, [look.theme, preview]);

  const loadSquads = useCallback(() => api<Squad[]>("/api/squads").then((s) => {
    setSquads(s);
    setSquadIdState((cur) => {
      const saved = cur ?? (typeof localStorage !== "undefined" ? localStorage.getItem("vpie.squad") : null);
      return saved && s.some((x) => x.id === saved) ? saved : s[0]?.id ?? null;
    });
  }).catch(() => {}), []);
  const reloadAgents = useCallback(() => { api<Agent[]>("/api/agents").then(setAgents).catch(() => {}); }, []);
  const loadInbox = useCallback(() => api<any[]>("/api/inbox?status=pending").then(setInbox).catch(() => {}), []);
  const loadWallet = useCallback(() => api("/api/wallet").then((w) => { setSpent(w.spentToday); setBudget(w.dailyBudget); }).catch(() => {}), []);
  const loadHealth = useCallback(() => api("/api/health").then((h) => setMode(h.mode)).catch(() => setMode("offline")), []);

  useEffect(() => { loadSquads(); reloadAgents(); loadInbox(); loadWallet(); loadHealth(); }, [loadSquads, reloadAgents, loadInbox, loadWallet, loadHealth]);
  useEvents((e) => {
    if (e.type === "squad.created" || e.type === "squad.done" || e.type === "squad.stopped" || e.type === "squad.restarted" || e.type === "review.approved" || e.type === "squad.deleted") loadSquads();
    if (e.type.startsWith("inbox.")) loadInbox();
    if (e.type === "model.call") setSpent((s) => s + (e.data.cost ?? 0));
    if (e.type === "agent.saved" || e.type === "agent.rollback" || e.type === "skill.installed") reloadAgents();
    if (e.type === "key.added" || e.type === "key.removed") loadHealth();
    if (e.type === "appearance.changed") reloadLook();
  });

  const setSquadId = useCallback((id: string | null) => {
    setSquadIdState(id);
    if (id) localStorage.setItem("vpie.squad", id);
  }, []);
  /** Ask, then delete a squad (stopping its agents). Moves you to the next squad. */
  const deleteSquad = useCallback(async (s: Squad) => {
    const live = s.status !== "done";
    if (!confirm(`${live ? "Stop and delete" : "Delete"} "${s.title}"?\n\nIts feed, tasks, inbox items, file history and workspace folder are removed${live ? " and its agents stop" : ""}. Spending stays in the Wallet. This can't be undone.`)) return false;
    await del(`/api/squads/${s.id}`);
    if (localStorage.getItem("vpie.squad") === s.id) localStorage.removeItem("vpie.squad");
    setSquadIdState((cur) => (cur === s.id ? null : cur));
    await loadSquads();
    setMsg(`Deleted "${s.title}"`); setTimeout(() => setMsg(null), 3200);
    return true;
  }, [loadSquads]);
  const toast = useCallback((m: string) => { setMsg(m); setTimeout(() => setMsg((x) => (x === m ? null : x)), 3200); }, []);

  const value = useMemo<Ctx>(() => ({
    squads, squadId, setSquadId, deleteSquad, squad: squads.find((s) => s.id === squadId) ?? null,
    agents, agentMap: Object.fromEntries(agents.map((a) => [a.id, a])), reloadAgents,
    look, reloadLook, previewTheme: setPreview, agentPanel, openAgent,
    mode, pendingInbox: inbox.length, pendingConnections: inbox.filter((i) => i.kind === "connection").length, spent, budget, toast,
  }), [look, reloadLook, agentPanel, squads, squadId, setSquadId, deleteSquad, agents, reloadAgents, mode, inbox, spent, budget, toast]);

  return <C.Provider value={value}>{children}{msg && <div className="toast rise">{msg}</div>}</C.Provider>;
}

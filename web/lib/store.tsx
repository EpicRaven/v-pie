"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, type Agent, type Squad } from "./api";
import { useEvents } from "./live";

interface Ctx {
  squads: Squad[]; squadId: string | null; setSquadId: (id: string | null) => void; squad: Squad | null;
  agents: Agent[]; agentMap: Record<string, Agent>; reloadAgents: () => void;
  mode: string; pendingInbox: number; pendingConnections: number; spent: number; budget: number;
  toast: (msg: string) => void;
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
    if (e.type === "squad.created" || e.type === "squad.done" || e.type === "review.approved") loadSquads();
    if (e.type.startsWith("inbox.")) loadInbox();
    if (e.type === "model.call") setSpent((s) => s + (e.data.cost ?? 0));
    if (e.type === "agent.saved" || e.type === "agent.rollback" || e.type === "skill.installed") reloadAgents();
    if (e.type === "key.added" || e.type === "key.removed") loadHealth();
  });

  const setSquadId = useCallback((id: string | null) => {
    setSquadIdState(id);
    if (id) localStorage.setItem("vpie.squad", id);
  }, []);
  const toast = useCallback((m: string) => { setMsg(m); setTimeout(() => setMsg((x) => (x === m ? null : x)), 3200); }, []);

  const value = useMemo<Ctx>(() => ({
    squads, squadId, setSquadId, squad: squads.find((s) => s.id === squadId) ?? null,
    agents, agentMap: Object.fromEntries(agents.map((a) => [a.id, a])), reloadAgents,
    mode, pendingInbox: inbox.length, pendingConnections: inbox.filter((i) => i.kind === "connection").length, spent, budget, toast,
  }), [squads, squadId, setSquadId, agents, reloadAgents, mode, inbox, spent, budget, toast]);

  return <C.Provider value={value}>{children}{msg && <div className="toast rise">{msg}</div>}</C.Provider>;
}

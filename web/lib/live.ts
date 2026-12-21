"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, wsUrl, type Task, type VEvent } from "./api";

type Listener = (e: VEvent) => void;
const listeners = new Set<Listener>();
let ws: WebSocket | null = null;
function ensureSocket() {
  if (typeof window === "undefined" || ws) return;
  const connect = () => {
    ws = new WebSocket(wsUrl());
    ws.onmessage = (m) => { const e = JSON.parse(m.data); listeners.forEach((l) => l(e)); };
    ws.onclose = () => { ws = null; setTimeout(() => listeners.size && ensureSocket(), 1500); };
  };
  connect();
}

/** One WebSocket for the whole app; every view is a projection of the event stream. */
export function useEvents(onEvent: Listener) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    const l: Listener = (e) => cb.current(e);
    listeners.add(l); ensureSocket();
    return () => { listeners.delete(l); };
  }, []);
}

/** Fetch JSON, and refetch (debounced) when an event matching `on` arrives. */
export function useApi<T>(path: string | null, on?: (e: VEvent) => boolean, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<any>(null);
  const load = useCallback(() => {
    if (!path) { setData(null); return Promise.resolve(); }
    return api<T>(path).then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message));
  }, [path]);
  useEffect(() => { load(); }, [load, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEvents((e) => { if (on?.(e)) { clearTimeout(timer.current); timer.current = setTimeout(load, 250); } });
  return { data, error, reload: load, setData };
}

export function useSquad(squadId: string | null) {
  const [events, setEvents] = useState<VEvent[]>([]);
  const [tasks, setTasks] = useState<Record<string, Task>>({});
  const [squad, setSquad] = useState<any>(null);
  const [cost, setCost] = useState(0);
  useEffect(() => {
    setEvents([]); setTasks({}); setSquad(null);
    if (!squadId) return;
    let live = true;
    api(`/api/squads/${squadId}`).then((s) => {
      if (!live) return;
      setSquad(s.squad); setEvents(s.events); setCost(s.cost ?? 0);
      setTasks(Object.fromEntries(s.tasks.map((t: Task) => [t.id, t])));
    });
    return () => { live = false; };
  }, [squadId]);
  useEvents((e) => {
    if (e.squadId !== squadId) return;
    setEvents((prev) => (prev.some((p) => p.id === e.id) ? prev : [...prev.slice(-2500), e]));
    if (e.data?.task) setTasks((prev) => ({ ...prev, [e.data.task.id]: e.data.task }));
    if (e.type === "model.call") setCost((c) => c + (e.data.cost ?? 0));
    if (e.type === "squad.done") setSquad((s: any) => s && { ...s, status: "done" });
    if (e.type === "squad.stopped") setSquad((s: any) => s && { ...s, status: "stopped", paused: 0 });
    if (e.type === "squad.restarted") setSquad((s: any) => s && { ...s, status: "running" });
    if (e.type === "squad.paused" || e.type === "squad.resumed") setSquad((s: any) => s && { ...s, paused: e.type === "squad.paused" ? 1 : 0 });
  });
  return { events, tasks: Object.values(tasks).sort((a, b) => a.createdAt - b.createdAt), squad, cost };
}

/** Re-render every few seconds so "2m ago" labels stay fresh. */
export function useTick(ms = 5000) {
  const [, set] = useState(0);
  useEffect(() => { const t = setInterval(() => set((n) => n + 1), ms); return () => clearInterval(t); }, [ms]);
}

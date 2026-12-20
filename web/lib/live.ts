"use client";
import { useEffect, useRef, useState } from "react";
import { api, wsUrl, type Task, type VEvent } from "./api";

/** One WebSocket for the whole app; every view is a projection of the event stream. */
export function useEvents(onEvent: (e: VEvent) => void) {
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    let ws: WebSocket | null = null, closed = false, timer: any;
    const connect = () => {
      ws = new WebSocket(wsUrl());
      ws.onmessage = (m) => cb.current(JSON.parse(m.data));
      ws.onclose = () => { if (!closed) timer = setTimeout(connect, 1500); };
    };
    connect();
    return () => { closed = true; clearTimeout(timer); ws?.close(); };
  }, []);
}

export function useSquad(squadId: string | null) {
  const [events, setEvents] = useState<VEvent[]>([]);
  const [tasks, setTasks] = useState<Record<string, Task>>({});
  const [squad, setSquad] = useState<any>(null);
  useEffect(() => {
    if (!squadId) { setEvents([]); setTasks({}); setSquad(null); return; }
    api(`/api/squads/${squadId}`).then((s) => {
      setSquad(s.squad); setEvents(s.events);
      setTasks(Object.fromEntries(s.tasks.map((t: Task) => [t.id, t])));
    });
  }, [squadId]);
  useEvents((e) => {
    if (e.squadId !== squadId) return;
    setEvents((prev) => [...prev.slice(-600), e]);
    if (e.data?.task) setTasks((prev) => ({ ...prev, [e.data.task.id]: e.data.task }));
    if (e.type === "squad.done") setSquad((s: any) => s && { ...s, status: "done" });
  });
  return { events, tasks: Object.values(tasks), squad };
}

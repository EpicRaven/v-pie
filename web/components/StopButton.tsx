"use client";
import { useEffect, useRef, useState } from "react";
import { post } from "@/lib/api";
import { useStore } from "@/lib/store";

/** Stop a running squad (two clicks, so it can't happen by accident), then offer Restart. */
export function StopButton({ squad, compact, busy = 0 }: { squad: { id: string; status: string } | null; compact?: boolean; busy?: number }) {
  const { toast } = useStore();
  const [phase, setPhase] = useState<"idle" | "confirm" | "stopping" | "restarting">("idle");
  const status = squad?.status;
  useEffect(() => { if (phase === "stopping" && status === "stopped") setPhase("idle"); if (phase === "restarting" && status !== "stopped") setPhase("idle"); }, [status, phase]);
  useEffect(() => { if (phase !== "confirm") return; const t = setTimeout(() => setPhase("idle"), 4000); return () => clearTimeout(t); }, [phase]);
  // A finished squad you messaged again still has agents at work: Stop ends their replies, the squad stays done.
  if (!squad || (status === "done" && !busy && phase === "idle")) return null;
  const doneButBusy = status === "done";

  if (status === "stopped" || phase === "restarting") return <button className="btn sm stop-restart" disabled={phase === "restarting"} title="Run the stopped tasks again"
    onClick={async () => { setPhase("restarting"); try { const r = await post(`/api/squads/${squad.id}/restart`); toast(r.tasks ? `Restarting ${r.tasks} task${r.tasks > 1 ? "s" : ""}` : "Restarting: Atlas plans again"); } catch (e) { setPhase("idle"); toast((e as Error).message); } }}>
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={phase === "restarting" ? "spin" : ""}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /></svg>
    {phase === "restarting" ? "Restarting…" : "Restart"}</button>;

  const stop = async () => {
    setPhase("stopping");
    try { await post(`/api/squads/${squad.id}/stop`); toast("Stopping: agents finish the step they're on, then stop"); if (doneButBusy) setTimeout(() => setPhase("idle"), 2500); }
    catch (e) { setPhase("idle"); toast((e as Error).message); }
  };
  if (phase === "confirm") return <span className="stop-confirm" role="group" aria-label="Confirm stop">
    <span className="stop-q">{doneButBusy ? `Stop ${busy} working agent${busy > 1 ? "s" : ""}?` : "Stop every agent?"}</span>
    <button className="btn sm stop-yes" onClick={stop} autoFocus>Stop</button>
    <button className="btn sm ghost" onClick={() => setPhase("idle")}>Keep going</button>
  </span>;
  return <button className={`btn sm stop-btn ${phase === "stopping" ? "stopping" : ""}`} disabled={phase === "stopping"} onClick={() => setPhase("confirm")}
    title="Stop every agent on this task. The feed and files stay; you can restart it.">
    <span className="stop-ic"><i /></span>{phase === "stopping" ? "Stopping…" : compact ? "Stop" : doneButBusy ? `Stop agents (${busy})` : "Stop task"}
  </button>;
}

/** True for a moment right after the squad flips to stopped, to play the power-down. */
export function useHalt(status: string | undefined) {
  const [h, setH] = useState(false);
  const prev = useRef(status);
  useEffect(() => {
    if (prev.current && prev.current !== "stopped" && status === "stopped") { setH(true); const t = setTimeout(() => setH(false), 1600); prev.current = status; return () => clearTimeout(t); }
    prev.current = status;
  }, [status]);
  return h;
}


/** Pause / resume a whole squad: every agent finishes the step it's on, then waits. Shown while anyone is at work. */
export function PauseButton({ squad, busy = 0, compact }: { squad: { id: string; status: string; paused?: number | boolean } | null; busy?: number; compact?: boolean }) {
  const { toast } = useStore();
  const [wait, setWait] = useState(false);
  if (!squad || squad.status === "stopped") return null;
  const paused = !!squad.paused;
  if (!paused && squad.status === "done" && !busy) return null;
  return <button className={`btn sm pause-btn ${paused ? "is-paused" : ""}`} disabled={wait}
    title={paused ? "Let every agent carry on" : "Pause every agent after the step it's on. Nothing is lost."}
    onClick={async () => { setWait(true); try { await post(`/api/squads/${squad.id}/pause`, { paused: !paused }); toast(paused ? "Resumed" : "Pausing: agents finish this step, then wait"); } catch (e) { toast((e as Error).message); } finally { setWait(false); } }}>
    {paused ? <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>
      : <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>}
    {paused ? (compact ? "Resume" : "Resume all") : (compact ? "Pause" : "Pause all")}</button>;
}

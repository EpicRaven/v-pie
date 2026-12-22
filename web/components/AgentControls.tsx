"use client";
import { useEffect, useState } from "react";
import { post } from "@/lib/api";
import { useStore } from "@/lib/store";
import type { Lane } from "@/components/Graph";

/** Pause / resume / stop one agent. The rest of the squad keeps going. */
export function AgentControls({ squadId, lane, name, size = "sm" }: { squadId: string | null | undefined; lane: Lane | undefined; name: string; size?: "sm" | "xs" }) {
  const { toast } = useStore();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!confirm) return; const t = setTimeout(() => setConfirm(false), 4000); return () => clearTimeout(t); }, [confirm]);
  if (!squadId || !lane) return null;
  const st = lane.state;
  if (st !== "working" && st !== "waiting" && st !== "paused") return null;
  const stopEv = (e: React.SyntheticEvent) => e.stopPropagation();
  const run = async (path: string, body: unknown, msg: string) => {
    setBusy(true);
    try { await post(`/api/squads/${squadId}/agents/${lane.id}/${path}`, body); toast(msg); } catch (e) { toast((e as Error).message); }
    finally { setBusy(false); setConfirm(false); }
  };
  const cls = `btn ${size} ac-btn`;
  return <span className="agent-ctl" onClick={stopEv} onKeyDown={stopEv} role="group" aria-label={`Controls for ${name}`}>
    {st === "paused"
      ? <button className={`${cls} ac-resume`} disabled={busy} title={`Resume ${name}`} onClick={() => run("pause", { paused: false }, `${name} resumed`)}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>Resume</button>
      : <button className={`${cls} ac-pause`} disabled={busy} title={`Pause ${name}: it finishes the step it's on, then waits`} onClick={() => run("pause", { paused: true }, `Pausing ${name} after this step`)}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1" /><rect x="14" y="4.5" width="4" height="15" rx="1" /></svg>Pause</button>}
    {confirm
      ? <button className={`${cls} ac-stop yes`} disabled={busy} autoFocus onClick={() => run("stop", {}, `Stopping ${name}. Retry its task any time`)}>Stop {name}?</button>
      : <button className={`${cls} ac-stop`} disabled={busy} title={`Stop ${name}'s task. The rest of the squad goes on`} onClick={() => setConfirm(true)}>
          <span className="ac-sq" />Stop</button>}
  </span>;
}

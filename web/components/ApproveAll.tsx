"use client";
import { useEffect, useState } from "react";
import { api, post } from "@/lib/api";
import { useEvents } from "@/lib/live";
import { useStore } from "@/lib/store";
import { Icon } from "./ui";

/** Whether a squad approves further low/medium-risk commands by itself. */
export function useAutoApprove(squadId: string | null) {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(false); if (squadId) api<{ on: boolean }>(`/api/squads/${squadId}/auto-approve`).then((r) => setOn(r.on)).catch(() => {}); }, [squadId]);
  useEvents((e) => { if (e.type === "approvals.auto" && e.squadId === squadId) setOn(!!e.data.on); });
  const set = (v: boolean) => squadId && post(`/api/squads/${squadId}/auto-approve`, { on: v }).then((r) => setOn(r.on));
  return [on, set] as const;
}

/** "N commands waiting · Approve all". With a squad, it can also keep approving the rest of that squad's commands. */
export function ApproveAll({ squadId, count, high = 0, compact }: { squadId?: string | null; count: number; high?: number; compact?: boolean }) {
  const { toast } = useStore();
  const [auto, setAuto] = useAutoApprove(squadId ?? null);
  const [keep, setKeep] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!count && !auto) return null;
  const go = async () => {
    setBusy(true);
    try {
      const r = await post<{ approved: number }>("/api/inbox/approve-all", { squadId: squadId ?? undefined, keepApproving: !!squadId && keep });
      toast(`Approved ${r.approved} command${r.approved === 1 ? "" : "s"}${keep && squadId ? " · the rest of this squad's will run without asking" : ""}`);
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  return <div className={`apall ${compact ? "compact" : ""} ${count ? "has" : "auto-only"}`} role="region" aria-label="Approvals">
    {count > 0 ? <>
      <span className="apall-ic"><Icon name="check" size={14} /></span>
      <span className="apall-txt"><b>{count} command{count === 1 ? "" : "s"}</b> waiting for your approval{high ? <span className="apall-hi"> · {high} high-risk</span> : null}</span>
      {squadId && !auto && <label className="apall-keep" title="Low and medium-risk commands from this squad run without asking. High-risk ones still ask; blocked ones stay blocked.">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> keep approving this squad</label>}
      <button className="btn sm pri" disabled={busy} onClick={go}>Approve all {count}</button>
    </> : <span className="apall-txt"><span className="apall-dot" />Auto-approving this squad&apos;s low and medium-risk commands · high-risk ones still ask</span>}
    {auto && <button className="btn sm ghost" onClick={() => setAuto(false)}>Turn off auto-approve</button>}
  </div>;
}

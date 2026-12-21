"use client";
import { useMemo, useState } from "react";
import { clock, Empty, modelLabel, num, Top, usd, useNames, ApiLink } from "@/components/ui";
import { API, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Span = { agent: string; kind: "model" | "tool" | "wait" | "hook"; start: number; end: number; label: string; cached?: boolean; error?: boolean };
type Step = { id: number; ts: number; agent: string; kind: string; label: string; what: string; inTok: number | null; cached: number | null; outTok: number | null; cost: number; ms: number | null; status: string; detail: any };
type Trace = { squad: any; start: number; end: number; spans: Span[]; steps: Step[]; checkpoints: { id: string; label: string; files: number; ts: number }[]; cost: number };
const dur = (ms: number) => ms < 1000 ? `${ms}ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
const tick = (ms: number) => ms < 60_000 ? `${Math.round(ms / 1000)}s` : ms < 3_600_000 ? `${(ms / 60_000).toFixed(ms < 600_000 ? 1 : 0).replace(/\.0$/, "")}m` : `${(ms / 3_600_000).toFixed(1)}h`;
const ORDER = ["atlas", "pixel", "forge", "sentinel", "scribe", "hook", "plug", "ledger"];
const rank = (x: string) => { const i = ORDER.indexOf(x); return i < 0 ? 4.5 : i; };
const STATUS: Record<string, string> = { ok: "c-green", cache: "c-acc", error: "c-red", refused: "c-red", blocked: "c-amber" };

export default function RunsPage() {
  const { squadId, squads, setSquadId, toast } = useStore();
  const name = useNames();
  const { data: t, reload } = useApi<Trace>(squadId ? `/api/squads/${squadId}/trace` : null,
    (e) => e.squadId === squadId && ["model.call", "tool.result", "tool.finished", "inbox.resolved", "checkpoint.created", "squad.done"].includes(e.type), [squadId]);
  const [agent, setAgent] = useState<string | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [cp, setCp] = useState<string | null>(null);
  const lanes = useMemo(() => [...new Set((t?.spans ?? []).map((s) => s.agent))].sort((a, b) => rank(a) - rank(b)), [t]);
  const steps = (t?.steps ?? []).filter((s) => !agent || s.agent === agent);
  const step = t?.steps.find((s) => s.id === sel) ?? steps.find((s) => s.status !== "ok" && s.status !== "cache") ?? steps.at(-1);
  const span = t ? Math.max(1, t.end - t.start) : 1;
  const ticks = Array.from({ length: 7 }, (_, i) => i / 6);
  const restore = async () => { if (!cp) return; const c = t?.checkpoints.find((x) => x.id === cp); if (!confirm(`Restore “${c?.label}”? Files written after it are rolled back.`)) return;
    await post(`/api/checkpoints/${cp}/restore`); toast(`Restored “${c?.label}”`); reload(); };

  if (!squadId) return <><Top title="Runs & Traces" /><Empty title="No runs yet">Drop a task on the Squad Feed and every model call, tool call and wait is traced here.</Empty></>;
  return <>
    <Top title="Runs & Traces" chips={t && <>
      <select className="in" style={{ width: 220, padding: "4px 8px", fontSize: "calc(12.5px * var(--fs, 1))" }} value={squadId} onChange={(e) => setSquadId(e.target.value)}>
        {squads.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
      <span className="chip">{dur(t.end - t.start)}</span><span className="chip">{usd(t.cost)}</span><span className="chip">{t.steps.length} steps</span></>}>
      <ApiLink className="btn pri" path={`/api/squads/${squadId}/export`}>Export trace</ApiLink>
    </Top>
    {!t ? <div className="page hint">Loading…</div> : <div className="split" style={{ gridTemplateColumns: "minmax(0,1fr) 310px" }}>
      <div className="page">
        <div className="row" style={{ marginBottom: 10 }}><b style={{ fontSize: "calc(13.5px * var(--fs, 1))" }}>Timeline</b>
          {[["model", "var(--acc)", "model call"], ["cached", "#818CF8", "cache read"], ["tool", "#64748B", "tool call"], ["hook", "#0E7490", "Hook command"], ["wait", "#FDBA74", "waiting"]].map(([k, c, l]) =>
            <span key={k} className="row" style={{ gap: 4, fontSize: "calc(11.5px * var(--fs, 1))", color: "var(--ink3)" }}><i style={{ width: 9, height: 9, borderRadius: 2, background: c, display: "inline-block" }} />{l}</span>)}</div>
        <div className="card pad"><div className="tl">
          <div className="axis"><div /><div>{ticks.map((p) => <span key={p} style={{ left: `${p * 100}%` }}>{tick(p * span)}</span>)}</div></div>
          {lanes.map((l) => <div key={l} className="lane-r" style={{ opacity: agent && agent !== l ? .4 : 1 }}>
            <b style={{ cursor: "pointer" }} onClick={() => setAgent(agent === l ? null : l)}>{name(l)}</b>
            <div className="track">{t.spans.filter((s) => s.agent === l).map((s, i) => {
              const left = ((s.start - t.start) / span) * 100, w = Math.max(.35, ((s.end - s.start) / span) * 100);
              return <div key={i} className={`sp ${s.kind} ${s.cached ? "cached" : ""} ${s.error ? "err" : ""}`} title={`${s.label} · ${dur(s.end - s.start)}`}
                style={{ left: `${Math.min(99.5, left)}%`, width: `${w}%` }}>{w > 4 ? s.label : ""}</div>;
            })}</div></div>)}
          {!lanes.length && <div className="hint">No spans yet.</div>}
        </div></div>
        <div className="row" style={{ margin: "20px 0 10px" }}><b style={{ fontSize: "calc(13.5px * var(--fs, 1))" }}>Steps</b>{agent && <span className="muted" style={{ fontSize: "calc(12.5px * var(--fs, 1))" }}>filtered: {name(agent)} <button className="tag" onClick={() => setAgent(null)}>clear</button></span>}</div>
        <div className="card" style={{ overflowX: "auto" }}><table className="tbl"><thead><tr><th>Time</th><th>Agent</th><th>Step</th><th>Model / tool</th><th>In / cached / out</th><th>Cost</th><th>Took</th><th>Status</th></tr></thead><tbody>
          {steps.slice(-200).reverse().map((s) => <tr key={s.id} className={`click ${step?.id === s.id ? "sel" : ""}`} onClick={() => setSel(s.id)}>
            <td className="muted mono" style={{ fontSize: "calc(11.5px * var(--fs, 1))", whiteSpace: "nowrap" }}>{new Date(s.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}</td><td>{name(s.agent)}</td>
            <td style={{ maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.label}</td>
            <td className="mono" style={{ fontSize: "calc(11.5px * var(--fs, 1))" }}>{s.kind === "model" ? modelLabel(s.what) : s.what}</td>
            <td className="mono" style={{ fontSize: "calc(11.5px * var(--fs, 1))", whiteSpace: "nowrap" }}>{s.inTok === null ? "—" : <>{num(s.inTok)} / <b>{num(s.cached ?? 0)}</b> / {num(s.outTok ?? 0)}</>}</td>
            <td>{s.kind === "model" ? usd(s.cost, 3) : "—"}</td><td>{s.ms === null ? "—" : dur(s.ms)}</td>
            <td><span className={`chip ${STATUS[s.status] ?? ""}`}>{s.status}</span></td></tr>)}
        </tbody></table>{!steps.length && <Empty title="No steps" />}</div>
      </div>
      <div className="side">
        {step ? <div>
          <div className="row"><b style={{ fontSize: "calc(15px * var(--fs, 1))" }}>Step {t.steps.indexOf(step) + 1}</b><span className={`chip ${STATUS[step.status] ?? ""}`}>{step.status}</span></div>
          <dl className="kv" style={{ marginTop: 10 }}>
            <dt>Agent</dt><dd>{name(step.agent)}</dd>
            <dt>{step.kind === "model" ? "Model" : "Called"}</dt><dd className="mono" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>{step.kind === "model" ? modelLabel(step.what) : step.what}</dd>
            {step.kind === "model" && <><dt>Tokens</dt><dd>{num(step.inTok ?? 0)} in · {num(step.cached ?? 0)} cached · {num(step.outTok ?? 0)} out</dd>
              <dt>Cost</dt><dd>{usd(step.cost, 4)}</dd><dt>Stopped</dt><dd>{step.detail?.stop ?? "—"}</dd></>}
            <dt>At</dt><dd>{new Date(step.ts).toLocaleTimeString()}{step.ms !== null ? ` · ${dur(step.ms)}` : ""}</dd>
          </dl>
          <div className="code" style={{ marginTop: 12, fontSize: "calc(11.5px * var(--fs, 1))", maxHeight: 260, overflowY: "auto" }}>{JSON.stringify(step.kind === "model" ? step.detail?.usage : step.detail, null, 1)?.slice(0, 4000)}</div>
        </div> : <div className="hint">Pick a step.</div>}
        <div>
          <div className="sec-t">Checkpoints</div>
          {t.checkpoints.slice().reverse().map((c, i) => <label key={c.id} className="row" style={{ padding: "8px 0", borderBottom: "1px solid var(--line2)", fontSize: "calc(12.5px * var(--fs, 1))", cursor: "pointer" }}>
            <input type="radio" name="cp" checked={cp === c.id} onChange={() => setCp(c.id)} />
            <span className="chip">cp {t.checkpoints.length - i}</span><span style={{ flex: 1 }}>{c.label}</span><span className="muted">{clock(c.ts)}</span></label>)}
          {!t.checkpoints.length && <div className="hint">Checkpoints are taken when the plan is ready and after each subtask.</div>}
          <div className="row" style={{ marginTop: 12 }}><button className="btn pri" disabled={!cp} onClick={restore}>Restore checkpoint</button></div>
          <div className="hint" style={{ marginTop: 10 }}>Restoring rolls back the squad's workspace files. Every model call, tool call and handoff stays in the trace, and Export gives you the full event log as JSON.</div>
        </div>
      </div>
    </div>}
  </>;
}

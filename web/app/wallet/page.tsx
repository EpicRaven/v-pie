"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Avatar, CountUp, Modal, modelLabel, num, pct, Top, usd, useNames } from "@/components/ui";
import { api, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Per = { agent: string; model: string; cost: number; rd: number; wr: number; inp: number; out: number; calls: number; hitRate: number };
type W = { spentToday: number; wouldHaveCost: number; savedToday: number; cacheHitRate: number; cacheHitRateYesterday: number | null; calls: number; dailyBudget: number; taskBudget: number;
  tokens: { read: number; write: number; uncached: number; output: number }; allOpusCost: number; toolCacheHits: number; toolRuns: number; finishedTasks: number; costPerTask: number | null; perAgent: Per[] };

export default function WalletPage() {
  const { data: w, reload } = useApi<W>("/api/wallet", (e) => e.type === "model.call" || e.type === "tool.finished" || e.type === "setting.changed");
  const name = useNames();
  const { agentMap } = useStore();
  const [budgets, setBudgets] = useState(false);
  const agents = Object.values((w?.perAgent ?? []).reduce<Record<string, Per & { models: string[] }>>((m, r) => {
    const a = m[r.agent] ?? { ...r, cost: 0, rd: 0, wr: 0, inp: 0, out: 0, calls: 0, models: [] };
    a.cost += r.cost; a.rd += r.rd; a.wr += r.wr; a.inp += r.inp; a.out += r.out; a.calls += r.calls; a.models.push(r.model); m[r.agent] = a; return m;
  }, {})).sort((a, b) => b.cost - a.cost);
  const worst = agents.filter((a) => a.calls >= 3).map((a) => ({ ...a, un: a.inp / Math.max(1, a.rd + a.wr + a.inp) })).sort((a, b) => b.un - a.un)[0];
  const delta = w && w.cacheHitRateYesterday !== null ? (w.cacheHitRate - w.cacheHitRateYesterday) * 100 : null;
  const routing = w && w.allOpusCost > 0 ? 1 - w.spentToday / w.allOpusCost : null;
  const used = w ? w.spentToday / Math.max(0.01, w.dailyBudget) : 0;

  return <>
    <Top title="Wallet & Cache" sub={<>So the squad doesn't burn your card · watched by <span className="tag">@Ledger</span></>}>
      <button className="btn pri" onClick={() => setBudgets(true)}>Budgets</button>
    </Top>
    {w && <div className="page">
      <CostModeCard />
      <div className="grid4" style={{ marginBottom: 16 }}>
        <div className="card pad"><div className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>Spent today</div><div style={{ fontSize: "calc(24px * var(--fs, 1))", fontWeight: 650, marginTop: 4 }}><CountUp value={w.spentToday} format={(n) => usd(n)} /> <span className="muted" style={{ fontSize: "calc(13px * var(--fs, 1))", fontWeight: 500 }}>/ {usd(w.dailyBudget, 0)}</span></div>
          <div className={`bar ${used > .8 ? "coral" : ""}`} style={{ marginTop: 8 }}><i style={{ width: `${Math.min(100, used * 100)}%` }} /></div></div>
        <div className="card pad"><div className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>Saved by caching today</div><div style={{ fontSize: "calc(24px * var(--fs, 1))", fontWeight: 650, marginTop: 4 }}><CountUp value={w.savedToday} format={(n) => usd(n)} /></div>
          <div className="hint">would have been {usd(w.wouldHaveCost)}</div></div>
        <div className="card pad"><div className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>Prompt-cache hit rate</div><div style={{ fontSize: "calc(24px * var(--fs, 1))", fontWeight: 650, marginTop: 4 }}><CountUp value={w.cacheHitRate} format={(n) => pct(n)} /></div>
          <div className="hint">{delta === null ? `${num(w.tokens.read)} tokens read from cache` : <span className={delta >= 0 ? "ok" : "err"}>{delta >= 0 ? "▲" : "▼"} {Math.abs(Math.round(delta))} pts vs yesterday</span>}</div></div>
        <div className="card pad"><div className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>Cost per finished task</div><div style={{ fontSize: "calc(24px * var(--fs, 1))", fontWeight: 650, marginTop: 4 }}>{w.costPerTask === null ? "—" : <CountUp value={w.costPerTask} format={(n) => usd(n)} />}</div>
          <div className="hint">{w.finishedTasks} tasks finished today · {w.calls} model calls</div></div>
      </div>
      <div className="grid2">
        <div className="card pad">
          <div className="sec-t">Per-agent tokens <span className="r row" style={{ gap: 10 }}>{[["var(--acc)", "cache read"], ["#A5B4FC", "cache write"], ["#D4D4D8", "uncached"]].map(([c, l]) =>
            <span key={l} className="row" style={{ gap: 4 }}><i style={{ width: 8, height: 8, borderRadius: 2, background: c }} />{l}</span>)}</span></div>
          {agents.map((a) => { const t = Math.max(1, a.rd + a.wr + a.inp); return <div key={a.agent} className="row" style={{ padding: "7px 0" }}>
            <div className="row" style={{ width: 120, gap: 8 }}><Avatar id={a.agent} size="xs" /><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{name(a.agent)}</b></div>
            <div className="tokbar" style={{ flex: 1 }}><i style={{ width: `${(a.rd / t) * 100}%` }} /><i style={{ width: `${(a.wr / t) * 100}%` }} /><i style={{ width: `${(a.inp / t) * 100}%` }} /></div>
            <b style={{ width: 70, fontSize: "calc(12.5px * var(--fs, 1))" }}>{pct(a.rd / t)} hit</b><span className="muted" style={{ width: 56, textAlign: "right", fontSize: "calc(12.5px * var(--fs, 1))" }}>{usd(a.cost)}</span></div>; })}
          {!agents.length && <div className="hint">No model calls today yet.</div>}
          {worst && worst.un > .1 && <div className="row" style={{ marginTop: 12, background: "var(--bg)", borderRadius: 8, padding: "10px 12px", alignItems: "flex-start" }}>
            <Avatar id="ledger" size="xs" /><div style={{ flex: 1, fontSize: "calc(12.5px * var(--fs, 1))", lineHeight: 1.5 }}><b>Ledger:</b> {name(worst.agent)}'s input is {pct(worst.un)} uncached
              {worst.calls < 6 ? " because its tasks are short and the cache hasn't warmed up yet." : ". Long, changing context (big tool outputs, edited prompts) breaks the cache prefix."}
              {agentMap[worst.agent]?.model.includes("opus") ? " It also runs on Opus; Sonnet would cost about half." : ""}</div>
            <Link className="btn sm" href={`/agents/new/?id=${worst.agent}`}>Tune</Link></div>}
        </div>
        <div className="card pad">
          <div className="sec-t">How V-Pie keeps costs down</div>
          {[["Prompt cache (provider)", "Tool list, squad header and each role are byte-identical prefixes, so repeat reads bill at ~10% of the input price.", `${pct(w.cacheHitRate)} hit`],
            ["Tool-result cache", "Same command on the same files reuses Hook's earlier output (tests, lint, installs).", `${w.toolCacheHits}/${w.toolRuns} hits`],
            ["Memory by search", "Agents pull memory and knowledge by keyword when they need it, not pasted into every message.", "on demand"],
            ["Skills load lazily", "Attached skills show only a name and description until an agent calls use_skill.", "on demand"],
            ["Model routing", "Haiku for docs, Sonnet for building, Opus only for planning.", routing === null ? "—" : `−${pct(routing)} vs all-Opus`],
            ["Recall briefs", "Agents start with short summaries of what teammates did instead of re-reading files and history.", "no model calls"],
            ["Scout, Recall, Hook, Plug, Ledger", "Five of the squad's agents are plain code: they never call a model.", "$0"],
            ["Tags don't loop", "Agent-to-agent replies are capped per squad, and the same tool call three times stops the agent.", "capped"],
            ["Credit hold", "Near the daily cap or when Anthropic is out of credit, every squad pauses and resumes on its own.", "auto"]].map(([t, d, v], i) =>
            <div key={t} className="lever"><span className="num">{i + 1}</span><div style={{ flex: 1 }}><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{t}</b><div className="hint">{d}</div></div><span className="chip">{v}</span></div>)}
        </div>
      </div>
      <div className="card pad row" style={{ marginTop: 16, flexWrap: "wrap", gap: 8 }}><b style={{ fontSize: "calc(13.5px * var(--fs, 1))", marginRight: 6 }}>Guardrails</b>
        <span className="chip">Per-task cap {usd(w.taskBudget)}</span><span className="chip">Daily cap {usd(w.dailyBudget)}</span><span className="chip">Per-agent daily caps</span>
        <span className="chip">Pause + tag you at the cap</span><span className="chip">Max steps per task</span>
        <button className="btn sm" style={{ marginLeft: "auto" }} onClick={() => setBudgets(true)}>Edit</button></div>
      {!!agents.length && <div className="card" style={{ marginTop: 16, overflow: "hidden" }}><table className="tbl"><thead><tr><th>Agent</th><th>Model</th><th>Calls</th><th>Input</th><th>Cache read</th><th>Cache write</th><th>Output</th><th>Cost</th></tr></thead><tbody>
        {w.perAgent.map((r) => <tr key={r.agent + r.model}><td>{name(r.agent)}</td><td>{modelLabel(r.model)}</td><td>{r.calls}</td><td>{num(r.inp)}</td><td>{num(r.rd)}</td><td>{num(r.wr)}</td><td>{num(r.out)}</td><td>{usd(r.cost, 3)}</td></tr>)}
      </tbody></table></div>}
    </div>}
    {budgets && w && <BudgetModal daily={w.dailyBudget} task={w.taskBudget} onClose={() => setBudgets(false)} onSaved={() => { setBudgets(false); reload(); }} />}
  </>;
}

function BudgetModal({ daily, task, onClose, onSaved }: { daily: number; task: number; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState(daily); const [t, setT] = useState(task); const [pauseAt, setPauseAt] = useState(95);
  const { toast } = useStore();
  useEffect(() => { api<{ pauseAtPct: number }>("/api/hold").then((h) => setPauseAt(h.pauseAtPct)).catch(() => {}); }, []);
  return <Modal title="Budgets" onClose={onClose} foot={<><button className="btn" onClick={onClose}>Cancel</button>
    <button className="btn pri" onClick={async () => { await post("/api/governance/budgets", { daily: d, task: t }); await post("/api/hold/settings", { pauseAtPct: pauseAt }); toast("Budgets saved"); onSaved(); }}>Save</button></>}>
    <div className="field"><label className="lb">Daily cap for the workspace ($)</label><input className="in" type="number" min={1} step={1} value={d} onChange={(e) => setD(Number(e.target.value))} /></div>
    <div className="field"><label className="lb">Default cap per task ($)</label><input className="in" type="number" min={0.1} step={0.1} value={t} onChange={(e) => setT(Number(e.target.value))} /></div>
    <div className="field"><label className="lb">Pause every squad at {pauseAt}% of the daily cap</label>
      <input type="range" min={50} max={100} step={5} value={pauseAt} onChange={(e) => setPauseAt(Number(e.target.value))} style={{ width: "100%" }} />
      <div className="hint">Squads stop before their next model call and resume on their own at midnight, when the daily budget resets. They also pause when Anthropic reports a low credit balance or a rate limit, and resume when it clears.</div></div>
    <div className="hint">When a per-task cap is hit, Ledger pauses that agent and asks you in the Inbox. Per-agent caps are set on each agent.</div>
  </Modal>;
}

type Mode = { id: string; label: string; hint: string };
function CostModeCard() {
  const { data, reload } = useApi<{ mode: string; modes: Mode[]; limits: { maxParallel: number; maxIterations: number } }>("/api/cost-mode", (e) => e.type === "cost.mode");
  const { toast } = useStore();
  if (!data) return null;
  const set = async (m: string) => { await post("/api/cost-mode", { mode: m }); reload(); toast(`Cost mode: ${data.modes.find((x) => x.id === m)?.label}`); };
  return <div className="card pad" style={{ marginBottom: 16 }}>
    <div className="sec-t">Cost mode <span className="chip">applies to every squad</span><span className="r">{data.limits.maxParallel} agents at a time · up to {data.limits.maxIterations} steps per task</span></div>
    <div className="modes">{data.modes.map((m) => <button key={m.id} className={`mode-opt ${data.mode === m.id ? "on" : ""}`} onClick={() => set(m.id)}>
      <span className="mode-radio" /><div><b>{m.label}</b><div className="hint">{m.hint}</div></div></button>)}</div>
  </div>;
}

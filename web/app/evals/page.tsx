"use client";
import Link from "next/link";
import { useState } from "react";
import { ago, Avatar, Empty, Modal, modelLabel, pct, Top, usd, useNames, since } from "@/components/ui";
import { del, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type M = { score: number; cost: number; steps: number; human: number } | null;
type Row = { id: string; name: string; version: number; testedVersion: number | null; previousVersion: number | null; suite: string[]; cases: number; latest: M; previous: M;
  delta: number | null; regression: boolean; trend: number[]; lastRun: number | null; lastChecks: { case: string; score: number; checks: { label: string; pass: boolean }[] }[];
  versions: { version: number; ts: number; model: string; prompt: string }[] };
type Sum = { tiles: { success: number | null; neededHuman: number | null; costPerTask: number | null; regressions: number }; agents: Row[];
  cases: { id: string; agent: string; title: string; brief: string; checks: any[] }[]; running: { done: number; total: number } | null };

export default function EvalsPage() {
  const { data, reload } = useApi<Sum>("/api/evals", (e) => e.type.startsWith("eval.") || e.type.startsWith("agent."));
  const { toast, reloadAgents } = useStore();
  const name = useNames();
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [failing, setFailing] = useState(false);
  const rows = data?.agents ?? [];
  const cur = rows.find((r) => r.id === sel) ?? rows.find((r) => r.regression) ?? rows.find((r) => r.previous) ?? rows[0];
  const t = data?.tiles;
  const run = async (agent?: string) => { try { await post("/api/evals/run", { agent }); toast(agent ? `Running ${name(agent)}'s suite` : "Running all evals"); reload(); } catch (e) { toast((e as Error).message); } };
  const rollback = async (r: Row) => { if (r.previousVersion === null) return; await post(`/api/agents/${r.id}/rollback`, { version: r.previousVersion }); reloadAgents(); toast(`${r.name} rolled back to v${r.previousVersion}'s behaviour`); reload(); };
  const prevPrompt = cur?.versions.find((v) => v.version === cur.previousVersion)?.prompt, curPrompt = cur?.versions.find((v) => v.version === cur.testedVersion)?.prompt;

  return <>
    <Top title="Evals" sub="Know whether a change to an agent made it better or worse">
      {data?.running && <span className="chip c-acc">Running {data.running.done}/{data.running.total}</span>}
      <button className="btn" onClick={() => setAdding(true)}>Add test cases</button>
      <button className="btn pri" disabled={!!data?.running} onClick={() => run()}>Run all evals</button>
    </Top>
    <div className="page">
      <div className="grid4" style={{ marginBottom: 16 }}>
        {[["Task success (last 7d)", pct(t?.success)], ["Needed a human", pct(t?.neededHuman)], ["Avg cost / task", usd(t?.costPerTask ?? null)], ["Regressions flagged", String(t?.regressions ?? 0)]].map(([l, v]) =>
          <div key={l} className="card pad"><div className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>{l}</div><div style={{ fontSize: "calc(24px * var(--fs, 1))", fontWeight: 650, letterSpacing: -.5, marginTop: 4 }}>{v}</div></div>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.35fr) minmax(0,1fr)", gap: 16, alignItems: "start" }}>
        <div className="card" style={{ overflow: "hidden" }}><table className="tbl"><thead><tr><th>Agent</th><th>Suite</th><th>Version</th><th>Score</th><th>Δ</th><th>Trend</th><th /></tr></thead><tbody>
          {rows.map((r) => <tr key={r.id} className={`click ${cur?.id === r.id ? "sel" : ""}`} onClick={() => setSel(r.id)}>
            <td><div className="row" style={{ gap: 8 }}><Avatar id={r.id} size="xs" /><b>{r.name}</b></div></td>
            <td className="ink2" style={{ maxWidth: 200, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.cases ? `${r.cases} case${r.cases > 1 ? "s" : ""} · ${r.suite[0]}` : <span className="muted">no cases</span>}</td>
            <td><span className="chip">v{r.testedVersion ?? r.version}</span>{r.testedVersion !== null && r.testedVersion !== r.version && <span className="chip c-amber" style={{ marginLeft: 4 }}>v{r.version} untested</span>}</td>
            <td><b>{r.latest ? pct(r.latest.score) : "—"}</b></td>
            <td className={r.delta === null ? "muted" : r.delta > 0 ? "ok" : r.delta < 0 ? "err" : ""}>{r.delta === null ? "—" : `${r.delta > 0 ? "+" : r.delta < 0 ? "−" : ""}${Math.abs(Math.round(r.delta))}`}</td>
            <td><div style={{ display: "flex", gap: 2, alignItems: "flex-end", height: 20 }}>{r.trend.map((s, i) => <i key={i} style={{ width: 5, height: Math.max(3, s * 20), borderRadius: 1, background: i === r.trend.length - 1 ? "var(--acc)" : "#D4D4D8" }} />)}</div></td>
            <td><button className="btn sm ghost" disabled={!!data?.running || !r.cases} onClick={(e) => { e.stopPropagation(); run(r.id); }}>Run</button></td>
          </tr>)}</tbody></table></div>

        {cur && <div className="card pad">
          <div className="row"><b style={{ fontSize: "calc(14.5px * var(--fs, 1))" }}>{cur.name} v{cur.testedVersion ?? cur.version}{cur.previousVersion !== null ? ` vs v${cur.previousVersion}` : ""}</b>
            {cur.regression ? <span className="chip c-red" style={{ marginLeft: "auto" }}>regressed</span> : cur.delta !== null && <span className="chip c-green" style={{ marginLeft: "auto" }}>no regression</span>}</div>
          {cur.previous && cur.latest ? <>
            {prevPrompt !== undefined && curPrompt !== undefined && prevPrompt !== curPrompt && <div className="hint" style={{ margin: "6px 0 10px" }}>Prompt changed between versions.</div>}
            <table className="tbl" style={{ marginTop: 10 }}><thead><tr><th>Metric</th><th>v{cur.previousVersion}</th><th>v{cur.testedVersion}</th></tr></thead><tbody>
              {([["Score", "score", pct, 1], ["Cost / task", "cost", (n: number) => usd(n, 3), -1], ["Steps / task", "steps", (n: number) => n.toFixed(1), -1], ["Needed a human", "human", pct, -1]] as const).map(([l, k, f, dir]) => {
                const a = cur.previous![k], b = cur.latest![k];
                return <tr key={k}><td>{l}</td><td>{f(a)}</td><td className={b === a ? "" : (b - a) * dir > 0 ? "ok" : "err"}>{f(b)}</td></tr>;
              })}</tbody></table>
            <div className="hint" style={{ margin: "10px 0" }}>Promotion rule: score must not drop more than 2 points. {cur.lastRun && `Last run ${since(cur.lastRun)}.`}</div>
          </> : <div className="hint" style={{ margin: "8px 0 12px" }}>{cur.latest ? `Scored ${pct(cur.latest.score)} on v${cur.testedVersion}. Change the agent and run again to compare versions.` : `${cur.name} hasn't been evaluated yet.`}</div>}
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {!!cur.lastChecks.length && <button className="btn" onClick={() => setFailing(true)}>See case results</button>}
            {cur.regression && <button className="btn pri" onClick={() => rollback(cur)}>Keep v{cur.previousVersion}</button>}
            <Link className="btn" href={`/agents/new/?id=${cur.id}`}>Edit {cur.name}</Link>
          </div>
          {!!cur.versions.length && <div className="hint" style={{ marginTop: 12 }}>Versions: {cur.versions.map((v) => `v${v.version} (${modelLabel(v.model)})`).join(" · ")}</div>}
        </div>}
      </div>
      <div className="card pad" style={{ marginTop: 16, fontSize: "calc(12.5px * var(--fs, 1))", lineHeight: 1.55 }}><b>How it works:</b> each case is a real task run in its own eval squad against the agent's current version. Checks look at the result: did the task finish, does a file exist or contain text, does a command pass. Eval squads never ask you anything and never show up in your feed or inbox.
        {!!data?.cases.length && <span className="muted"> {data.cases.length} cases in the suite.</span>}</div>
      {!rows.length && <Empty title="No agents to evaluate" />}
    </div>
    {adding && <AddCase onClose={() => setAdding(false)} cases={data?.cases ?? []} onSaved={() => { reload(); }} />}
    {failing && cur && <Modal wide title={`${cur.name} · last results`} onClose={() => setFailing(false)}>
      {cur.lastChecks.map((c, i) => <div key={i} style={{ padding: "8px 0", borderBottom: "1px solid var(--line2)" }}>
        <div className="row"><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{c.case}</b><span className={`chip ${c.score >= 1 ? "c-green" : c.score > 0 ? "c-amber" : "c-red"}`} style={{ marginLeft: "auto" }}>{pct(c.score)}</span></div>
        <div className="picks" style={{ marginTop: 6 }}>{c.checks.map((k, j) => <span key={j} className={`chip ${k.pass ? "c-green" : "c-red"}`}>{k.pass ? "✓" : "✕"} {k.label}</span>)}</div></div>)}
    </Modal>}
  </>;
}

function AddCase({ onClose, onSaved, cases }: { onClose: () => void; onSaved: () => void; cases: Sum["cases"] }) {
  const { agents } = useStore();
  const name = useNames();
  const [agent, setAgent] = useState("forge"); const [title, setTitle] = useState(""); const [brief, setBrief] = useState("");
  const [file, setFile] = useState(""); const [text, setText] = useState(""); const [cmd, setCmd] = useState(""); const [err, setErr] = useState("");
  const save = async () => {
    setErr("");
    const checks: any[] = [{ type: "task_done" }];
    if (file && text) checks.push({ type: "file_contains", pattern: file, text }); else if (file) checks.push({ type: "file_exists", pattern: file });
    if (cmd) checks.push({ type: "command", command: cmd });
    try { await post("/api/evals/cases", { agent, title, brief, checks }); setTitle(""); setBrief(""); setFile(""); setText(""); setCmd(""); onSaved(); } catch (e) { setErr((e as Error).message); }
  };
  return <Modal wide title="Test cases" onClose={onClose} foot={<><button className="btn" onClick={onClose}>Close</button><button className="btn pri" onClick={save}>Add case</button></>}>
    <div className="grid2">
      <div>
        <div className="field"><label className="lb">Agent</label><select className="in" value={agent} onChange={(e) => setAgent(e.target.value)}>
          {agents.filter((a) => a.kind === "llm").map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        <div className="field"><label className="lb">Title</label><input className="in" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Adds an idempotency key" /></div>
        <div className="field"><label className="lb">Task brief</label><textarea className="ta" rows={3} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Write api/pay.ts that creates a payment intent with an idempotency key." /></div>
        <div className="field"><label className="lb">Passes when</label>
          <div className="hint" style={{ marginBottom: 6 }}>The task finishes, and optionally:</div>
          <input className="in" style={{ marginBottom: 6 }} value={file} onChange={(e) => setFile(e.target.value)} placeholder="a file path contains… (e.g. api/pay)" />
          <input className="in" style={{ marginBottom: 6 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="…and that file contains this text (e.g. idempotencyKey)" />
          <input className="in mono" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="a command exits 0 (e.g. npm test)" /></div>
        {err && <div className="err-box">{err}</div>}
      </div>
      <div>
        <div className="sec-t">In the suite · {cases.length}</div>
        <div style={{ maxHeight: 380, overflowY: "auto" }}>{cases.map((c) => <div key={c.id} className="row" style={{ padding: "7px 0", borderBottom: "1px solid var(--line2)", fontSize: "calc(12.5px * var(--fs, 1))" }}>
          <Avatar id={c.agent} size="xs" /><div style={{ flex: 1, minWidth: 0 }}><b>{c.title}</b><div className="hint">{name(c.agent)} · {c.checks.length} checks</div></div>
          <button className="btn sm ghost danger" onClick={async () => { await del(`/api/evals/cases/${c.id}`); onSaved(); }}>Remove</button></div>)}</div>
      </div>
    </div>
  </Modal>;
}

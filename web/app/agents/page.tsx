"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Avatar, Empty, modelLabel, num, pct, Top, useNames, usd, ago, since } from "@/components/ui";
import { del, post, type Agent } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

const TOOL_LABEL: Record<string, string> = { "files.read": "fs.read", "files.write": "fs.write", shell: "shell.run", memory: "memory", connections: "ask Plug", ask: "ask you", review: "review", skills: "skills", remote: "ssh" };
const AUTONOMY: Record<string, string> = { strict: "Ask every step", default: "Ask for risky actions", auto: "Full auto in sandbox" };
type Stats = Record<string, { posts: number; shared: number; toolCalls: number; success: number | null; modelCalls: number; cacheHits: number; cost: number; tagged: number; squads: number; mostTagged: boolean; talksTo: string[] }>;

export default function AgentsPage() {
  const { agents, reloadAgents, toast } = useStore();
  const { data: stats } = useApi<Stats>("/api/agents/stats", (e) => e.type === "post" || e.type === "tool.finished" || e.type === "model.call");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string>("hook");
  const list = useMemo(() => agents.filter((a) => !q || `${a.name} ${a.role} ${a.bio ?? ""}`.toLowerCase().includes(q.toLowerCase())), [agents, q]);
  const cur = agents.find((a) => a.id === sel) ?? agents[0];
  const builtins = agents.filter((a) => a.builtin).length;
  return <>
    <Top title="Agents" sub={`${builtins} built-in agents${agents.length > builtins ? ` · ${agents.length - builtins} of yours` : ""} · remix them or build your own`}>
      <input className="in" style={{ width: 260 }} placeholder="Search agents or roles…" value={q} onChange={(e) => setQ(e.target.value)} />
      <Link className="btn pri" href="/agents/new/">+ Create agent</Link>
    </Top>
    <div className="split" style={{ gridTemplateColumns: "minmax(0,1fr) 380px" }}>
      <div className="page"><div className="grid3">
        {list.map((a) => <AgentCard key={a.id} a={a} s={stats?.[a.id]} on={cur?.id === a.id} onClick={() => setSel(a.id)} />)}
        <Link href="/agents/new/" className="card acard new"><div><b style={{ fontSize: "calc(13.5px * var(--fs, 1))" }}>+ Create agent</b><div className="hint" style={{ marginTop: 20 }}>or remix one of the defaults</div></div></Link>
      </div>
        {!list.length && <Empty title="No agents match">Try a different search.</Empty>}
      </div>
      {cur && <Profile a={cur} s={stats?.[cur.id]} onChanged={reloadAgents} toast={toast} />}
    </div>
  </>;
}

function AgentCard({ a, s, on, onClick }: { a: Agent; s?: Stats[string]; on: boolean; onClick: () => void }) {
  return <div className={`card acard ${on ? "on" : ""}`} onClick={onClick}>
    <div className="row"><Avatar id={a.id} live={a.kind === "llm" || a.id === "hook" || a.id === "plug"} />
      <div style={{ minWidth: 0 }}><b style={{ fontSize: "calc(14px * var(--fs, 1))" }}>{a.name}</b><div><span className={`chip ${a.id === "atlas" ? "c-acc" : ""}`}>{a.role}</span></div></div></div>
    <div className="d">{a.bio || a.prompt.slice(0, 110)}</div>
    <div className="f"><span><b>{s ? num(s.posts) : "—"}</b> posts</span><span>{modelLabel(a.model)}</span>{!a.builtin && <span className="chip c-out">custom · v{a.version ?? 1}</span>}</div>
  </div>;
}

function Profile({ a, s, onChanged, toast }: { a: Agent; s?: Stats[string]; onChanged: () => void; toast: (m: string) => void }) {
  const name = useNames();
  const router = useRouter();
  const { data: versions, reload } = useApi<{ version: number; ts: number; agent: Agent }[]>(a.kind === "llm" ? `/api/agents/${a.id}/versions` : null, (e) => e.type.startsWith("agent."), [a.id]);
  const isTool = a.id === "hook";
  const tiles: [string, string][] = a.kind === "system"
    ? [[num(s?.toolCalls ?? 0), isTool ? "tool calls" : "actions"], [pct(s?.success ?? null), "success"], [num(s?.cacheHits ?? 0), "cache hits"]]
    : [[num(s?.modelCalls ?? 0), "model calls"], [s?.modelCalls ? pct((s.cacheHits ?? 0) / s.modelCalls) : "—", "cache hit rate"], [usd(s?.cost ?? 0), "spent"]];
  const tools = a.kind === "system" ? (a.id === "hook" ? ["shell.run", "git", "npm", "http.fetch", "fs.read/write"] : a.id === "plug" ? ["MCP registry", "connections"] : ["usage meter", "budgets"])
    : (a.tools?.length ? a.tools : Object.keys(TOOL_LABEL)).map((t) => TOOL_LABEL[t] ?? t);
  const rollback = async (v: number) => { await post(`/api/agents/${a.id}/rollback`, { version: v }); onChanged(); reload(); toast(`${a.name} rolled back to v${v} (saved as a new version)`); };
  const duplicate = async () => {
    const r = await post<Agent>("/api/agents", { name: `${a.name} copy`, role: a.role, prompt: a.prompt, model: a.model, effort: a.effort, tasks: a.tasks, tools: a.tools, autonomy: a.autonomy, budgetTaskUsd: a.budgetTaskUsd, dailyBudgetUsd: a.dailyBudgetUsd, bio: a.bio, skills: a.skills });
    onChanged(); router.push(`/agents/new/?id=${r.id}`);
  };
  const remove = async () => { if (!confirm(`Delete ${a.name}?`)) return; await del(`/api/agents/${a.id}`); onChanged(); toast(`${a.name} deleted`); };
  return <div className="profile" style={{ background: "var(--card)", borderLeft: "1px solid var(--line)" }}>
    <div className="cover" />
    <div style={{ padding: "0 22px 24px", marginTop: -42 }}>
      <Avatar id={a.id} size="lg" />
      <div className="row" style={{ marginTop: 10 }}><b style={{ fontSize: "calc(20px * var(--fs, 1))", letterSpacing: -.3 }}>{a.name}</b><span className="chip">{a.role}</span></div>
      <div className="muted" style={{ fontSize: "calc(12.5px * var(--fs, 1))", marginTop: 2 }}>@{a.id} · {a.builtin ? "built-in" : `custom · v${a.version ?? 1}`} · in {s?.squads ?? 0} squad{s?.squads === 1 ? "" : "s"}{s?.mostTagged ? " · most tagged this week" : ""}</div>
      <p className="ink2" style={{ fontSize: "calc(13.5px * var(--fs, 1))", lineHeight: 1.55, margin: "10px 0 14px" }}>{a.bio || a.prompt.slice(0, 220)}</p>
      <div className="grid3" style={{ gap: 8 }}>{tiles.map(([v, l]) => <div key={l} className="stat"><b>{v}</b><span>{l}</span></div>)}</div>
      <div className="sec-t" style={{ marginTop: 18 }}>Tools it can use</div>
      <div className="picks">{tools.map((t) => <span key={t} className="chip c-out">{t}</span>)}</div>
      {a.kind === "llm" && !!a.tasks?.length && <><div className="sec-t" style={{ marginTop: 14 }}>Tasks it claims</div>
        <div className="picks">{a.tasks.map((t) => <span key={t} className="chip">{t}</span>)}</div></>}
      {!!a.skills?.length && <><div className="sec-t" style={{ marginTop: 14 }}>Skills <Link href="/skills/" className="r tag">Browse →</Link></div>
        <div className="picks">{a.skills.map((t) => <span key={t} className="chip c-acc">{t.split("/").pop()}</span>)}</div></>}
      <dl className="kv" style={{ marginTop: 16 }}>
        <dt>Model</dt><dd>{a.kind === "system" ? "Deterministic · no model calls" : `${modelLabel(a.model)} · effort ${a.effort}`}</dd>
        <dt>Permissions</dt><dd>{a.kind === "system" ? (isTool ? "Runs in sandbox · Governance rules" : "System agent") : AUTONOMY[a.autonomy ?? "default"]}</dd>
        {a.kind === "llm" && <><dt>Budget</dt><dd>{usd(a.budgetTaskUsd)} / task{a.dailyBudgetUsd ? ` · ${usd(a.dailyBudgetUsd)} / day` : ""}</dd></>}
        <dt>Memory</dt><dd>Squad memory + workspace decisions</dd>
        <dt>Talks to</dt><dd>{s?.talksTo?.length ? <div className="stack">{s.talksTo.map((t) => <Avatar key={t} id={t} size="xs" />)}</div> : <span className="muted">No mentions yet</span>}</dd>
        <dt>Tagged</dt><dd>{num(s?.tagged ?? 0)} times</dd>
      </dl>
      <div className="row" style={{ marginTop: 18, flexWrap: "wrap", gap: 8 }}>
        {a.kind === "llm" && <Link className="btn pri" href={`/agents/new/?id=${a.id}`}>Edit agent</Link>}
        {a.kind === "llm" && <button className="btn" onClick={duplicate}>Duplicate</button>}
        <Link className="btn" href="/runs/">View activity</Link>
        {!a.builtin && <button className="btn danger" onClick={remove}>Delete</button>}
      </div>
      {!!versions?.length && <><div className="sec-t" style={{ marginTop: 22 }}>Versions <span className="r">changes to behaviour create a new version</span></div>
        <div className="card">{versions.slice(0, 6).map((v) => <div key={v.version} className="row" style={{ padding: "8px 12px", borderBottom: "1px solid var(--line2)", fontSize: "calc(12.5px * var(--fs, 1))" }}>
          <b>v{v.version}</b><span className="muted">{modelLabel(v.agent.model)} · {since(v.ts)}</span>
          {v.version === (a.version ?? 1) ? <span className="chip c-green" style={{ marginLeft: "auto" }}>live</span>
            : <button className="btn sm" style={{ marginLeft: "auto" }} onClick={() => rollback(v.version)}>Roll back</button>}
        </div>)}</div></>}
      {a.kind === "system" && <div className="hint" style={{ marginTop: 16 }}>{name(a.id)} is a deterministic system agent: it never calls a model, so it costs nothing to run.</div>}
    </div>
  </div>;
}

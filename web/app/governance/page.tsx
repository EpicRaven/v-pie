"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { clock, Seg, Top, useNames, ApiLink } from "@/components/ui";
import { API, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Action = "allow" | "ask" | "block";
type Gov = { policies: Record<string, Action>; categories: { id: string; label: string; hint: string }[]; budgets: { daily: number; task: number };
  sandbox: { mode: string; timeoutSec: number; network: string; limits: string; maxParallelAgents: number; alwaysBlocked: string[] };
  keys: { id: string; provider: string; label: string; last4: string }[]; mode: string; models: number };
type Audit = { id: number; ts: number; type: string; actor: string; squadTitle: string | null; data: any };

function describe(a: Audit, name: (id: string) => string): string {
  const d = a.data ?? {};
  switch (a.type) {
    case "inbox.resolved": return `${d.decision === "denied" ? "Denied" : d.decision === "approved" ? "Approved" : "Answered"} ${d.title ?? "a request"}${d.scope === "task" ? " for the rest of the task" : ""}`;
    case "tool.blocked": return `Blocked ${d.command ?? "a command"}${d.reason ? ` · ${d.reason}` : ""}`;
    case "policy.changed": return `Changed policy: ${d.category} ${d.from} → ${d.to}`;
    case "budget.changed": return d.pauseAtPct ? `Squads now pause at ${d.pauseAtPct}% of the daily budget` : `Changed budgets: daily $${d.to?.daily}, per task $${d.to?.task}`;
    case "hold.started": return `Paused all squads: ${d.reason}`;
    case "hold.ended": return d.by === "you" ? "Resumed all squads by hand" : "Squads resumed automatically";
    case "connection.connected": return `Connected ${d.name}`;
    case "connection.denied": return `Denied ${d.name}`;
    case "connection.removed": return `Removed ${d.name}`;
    case "connection.access": return `Changed who can use ${d.name}`;
    case "key.added": return `Added an API key${d.label ? ` (${d.label})` : ""}`;
    case "key.removed": return "Removed an API key";
    case "review.approved": return "Approved the review";
    case "review.changes": return "Requested changes";
    case "checkpoint.restored": return `Restored checkpoint “${d.label ?? ""}”`;
    case "policy.applied": return `Policy change applied to waiting approvals: ${d.approved ?? 0} approved, ${d.denied ?? 0} denied`;
    case "inbox.approve_all": return `Approved all ${d.count ?? 0} waiting commands${d.keepApproving ? " and turned on auto-approve" : ""}`;
    case "automation.saved": return `Saved automation ${d.name ?? ""}`;
    case "automation.deleted": return "Deleted an automation";
    case "machine.added": return `Added remote machine ${d.id} (${d.host})`;
    case "machine.updated": return `Changed remote machine ${d.id}${d.mode ? ` · mode ${d.mode}` : ""}${d.everywhere !== undefined ? ` · any squad ${d.everywhere ? "on" : "off"}` : ""}`;
    case "machine.removed": return `Removed remote machine ${d.id}`;
    case "machine.trusted": return `Trusted ${d.id}'s host key ${String(d.fingerprint).slice(0, 20)}…`;
    case "machine.exec": return `Ran \`${d.command}\` on ${d.machine}`;
    case "automation.fired": return `Automation started a run (${d.reason ?? "schedule"})`;
    case "skill.installed": return `Installed skill ${d.id}`;
    case "skill.removed": return `Uninstalled skill ${d.id}`;
    case "squad.paused": return "Paused the squad";
    case "squad.resumed": return "Resumed the squad";
    case "agent.saved": return `Saved ${name(d.agent)} v${d.version ?? 1}`;
    case "agent.rollback": return `Rolled ${name(d.agent)} back to v${d.to}`;
    case "agent.deleted": return `Deleted agent ${d.agent}`;
    case "memory.accepted": return `Accepted a workspace rule: ${String(d.text ?? "").slice(0, 60)}`;
    default: return a.type;
  }
}

export default function GovernancePage() {
  const { data: g, reload } = useApi<Gov>("/api/governance", (e) => e.type === "policy.changed" || e.type === "key.added" || e.type === "key.removed");
  const { data: audit } = useApi<Audit[]>("/api/audit", () => true);
  const { toast } = useStore();
  const name = useNames();
  const [p, setP] = useState<Record<string, Action> | null>(null);
  useEffect(() => { if (g && !p) setP(g.policies); }, [g, p]);
  // Each click saves and applies at once; approvals already waiting are re-checked by the engine.
  const [saving, setSaving] = useState<string | null>(null);
  const choose = async (cat: string, label: string, a: Action) => {
    if (!p || p[cat] === a) return;
    const prev = p; setP({ ...p, [cat]: a }); setSaving(cat);
    try {
      const r = await post<{ applied?: { approved: number; denied: number } }>("/api/governance/policies", { [cat]: a });
      const n = r.applied ?? { approved: 0, denied: 0 };
      toast(`${label}: ${LABEL[a]} · applied now${n.approved ? ` · ${n.approved} waiting approved` : ""}${n.denied ? ` · ${n.denied} waiting denied` : ""}`);
      reload();
    } catch (e) { setP(prev); toast((e as Error).message); } finally { setSaving(null); }
  };
  const LABEL: Record<Action, string> = { allow: "Allow", ask: "Ask", block: "Block" };

  return <>
    <Top title="Governance" sub="Policies, sandbox, models, secrets and audit">
      <ApiLink path="/api/audit.csv">Export audit log</ApiLink>
    </Top>
    {g && p && <div className="page"><div className="grid2">
      <div className="col">
        <div className="card pad">
          <div className="sec-t">Action policies <span className="chip">workspace default</span><span className="r">applies instantly · agents can only be stricter</span></div>
          {g.categories.map((c) => <div key={c.id} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line2)" }}>
            <div style={{ flex: 1 }}><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{c.label}</b><div className="hint">{c.hint}</div></div>
            <div className="seg">{(["allow", "ask", "block"] as Action[]).map((a) => <button key={a} className={`${p[c.id] === a ? `on ${a}` : ""}`} disabled={saving === c.id} onClick={() => choose(c.id, c.label, a)}>{LABEL[a]}</button>)}</div>
          </div>)}
          <div className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line2)" }}>
            <div style={{ flex: 1 }}><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>Destructive commands</b><div className="hint">{g.sandbox.alwaysBlocked.join(" · ")}</div></div>
            <span className="chip c-red">Always blocked</span></div>
        </div>
        <div className="card pad">
          <div className="sec-t">Sandbox</div>
          <dl className="kv">
            <dt>Runtime</dt><dd>{g.sandbox.mode === "docker" ? "Docker container per command" : "Squad workspace folder on this machine"}</dd>
            <dt>Limits</dt><dd>{g.sandbox.limits} · {g.sandbox.timeoutSec}s per command</dd>
            <dt>Network</dt><dd>{g.sandbox.network}</dd>
            <dt>Parallel agents</dt><dd>{g.sandbox.maxParallelAgents}</dd>
            <dt>Git</dt><dd>agents never push, merge or deploy without your approval</dd>
          </dl>
          {g.sandbox.mode !== "docker" && <div className="hint" style={{ marginTop: 10 }}>Set <span className="mono">VPIE_SANDBOX=docker</span> to run each command in a container with no network.</div>}
        </div>
      </div>
      <div className="col">
        <div className="card pad">
          <div className="sec-t">Models & keys <Link href="/settings/" className="r tag">Manage →</Link></div>
          <table className="tbl"><thead><tr><th>Provider</th><th>Models</th><th>Key</th><th>Mode</th></tr></thead><tbody>
            <tr><td><b>Anthropic</b></td><td>{g.models ? `${g.models} fetched` : "Opus, Sonnet, Haiku"}</td>
              <td>{g.keys.length ? <span className="chip c-green">your key ••••{g.keys[0].last4}</span> : g.mode === "env" ? <span className="chip c-green">from environment</span> : <span className="chip">none</span>}</td>
              <td>{g.mode === "mock" ? <span className="chip c-amber">demo (scripted)</span> : <span className="chip c-acc">live</span>}</td></tr></tbody></table>
          <div className="hint" style={{ marginTop: 10 }}>Keys are encrypted at rest and never placed in prompts. MCP tokens are attached at the tool-call boundary, so agents never see them.</div>
        </div>
        <div className="card pad">
          <div className="sec-t">Team <span className="chip">1 member</span></div>
          <table className="tbl"><thead><tr><th>Member</th><th>Role</th><th>Can approve</th></tr></thead><tbody>
            <tr><td><b>You</b></td><td>Owner</td><td>everything</td></tr></tbody></table>
          <div className="hint" style={{ marginTop: 8 }}>V-Pie runs as a single-user app on your machine. Every decision below is recorded as yours.</div>
        </div>
        <div className="card pad">
          <div className="sec-t">Audit log <span className="r">{audit?.length ?? 0} recent</span></div>
          <div style={{ maxHeight: 420, overflowY: "auto" }}><table className="tbl"><thead><tr><th>Time</th><th>Actor</th><th>Action</th></tr></thead><tbody>
            {(audit ?? []).slice(0, 120).map((a) => <tr key={a.id}><td className="mono muted" style={{ fontSize: "calc(11.5px * var(--fs, 1))" }}>{new Date(a.ts).toDateString() === new Date().toDateString() ? clock(a.ts) : new Date(a.ts).toLocaleDateString()}</td>
              <td style={{ whiteSpace: "nowrap" }}>{name(a.actor)}</td>
              <td className={a.type === "tool.blocked" || a.data?.decision === "denied" ? "err" : ""}>{describe(a, name)}{a.squadTitle && <span className="muted"> · {a.squadTitle}</span>}</td></tr>)}
          </tbody></table>{!audit?.length && <div className="hint">Approvals, blocks, policy and key changes appear here.</div>}</div>
        </div>
      </div>
    </div></div>}
  </>;
}

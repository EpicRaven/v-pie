"use client";
import { useState } from "react";
import { post, type InboxItem } from "@/lib/api";
import { useStore } from "@/lib/store";
import { Icon, ServiceTile, useNames } from "./ui";
import { ConnectSteps, useConnect, type McpServer } from "./Connect";
import { api } from "@/lib/api";
import { useEffect } from "react";

const resolve = (id: string, decision: string, response?: string, data?: Record<string, string>) =>
  post(`/api/inbox/${id}/resolve`, { decision, response, data });

/** The controls for one thing waiting on you. Used in the feed, Live Build and the Inbox. */
export function InboxActions({ item, onDone, full }: { item: InboxItem; onDone?: () => void; full?: boolean }) {
  const name = useNames();
  const { toast } = useStore();
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const [denying, setDenying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const d = item.detail ?? {};
  const go = async (decision: string, response?: string, data?: Record<string, string>) => {
    setBusy(true); setErr(null);
    try { await resolve(item.id, decision, response, data); onDone?.(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  if (item.status !== "pending") return <div className="hint" style={{ marginTop: 8 }}>
    {item.status === "approved" ? "✓ Approved" : item.status === "answered" ? `✓ Answered: ${item.response ?? ""}` : item.status === "denied" ? `Denied${item.response ? `: ${item.response}` : ""}` : "Dismissed"}</div>;

  if (item.kind === "skill") return <div className="col" style={{ gap: 8, marginTop: 10 }}>
    {(d.suggestions ?? []).map((sg: any) => <div key={sg.skillId + sg.agent} className="row" style={{ gap: 10, padding: "9px 11px", border: "1px solid var(--line)", borderRadius: 9, background: "var(--card)", flexWrap: "nowrap" }}>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{sg.name.replace(/^.*:/, "")}</b>{sg.official && <span className="chip c-acc">Anthropic</span>}
          <span className="muted mono" style={{ fontSize: "calc(11px * var(--fs, 1))", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sg.repo}</span></div>
        <div className="hint" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>For {name(sg.agent)} · “{sg.taskTitle}” · {sg.description}</div>
      </div>
      <a className="btn sm pri" href={`/skills/?open=${encodeURIComponent(sg.skillId)}&for=${sg.agent}`}>Review & install for {name(sg.agent)}</a>
    </div>)}
    <div className="row" style={{ gap: 8 }}><span className="hint">You read each SKILL.md before it installs. This card closes once every skill is attached.</span><span style={{ flex: 1 }} />
      <button className="btn sm" disabled={busy} onClick={() => go("dismissed")}>Not now</button></div>
  </div>;

  if (item.kind === "connection") return <div className="mcp">
    <div className="head">
      <ServiceTile name={d.service ?? "?"} />
      <div style={{ flex: 1, minWidth: 0 }}><b style={{ textTransform: "capitalize" }}>{d.service} MCP</b>
        <div className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>For @{name(d.requestedBy)} · {d.capability}</div></div>
    </div>
    <PlugSuggest service={d.service ?? ""} onConnected={(u) => go("approved", undefined, { url: u })} />
    <div className="row" style={{ marginTop: 10, gap: 8, flexWrap: "wrap" }}>
      <input className="in" style={{ flex: "2 1 220px" }} placeholder={`or paste a ${d.service} MCP server URL (https://…)`} value={url} onChange={(e) => setUrl(e.target.value)} />
      <input className="in" style={{ flex: "1 1 160px" }} placeholder="Access token (stored encrypted)" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
    </div>
    {err && <div className="err-box" style={{ marginTop: 8 }}>{err}</div>}
    <div className="row" style={{ marginTop: 10, justifyContent: "flex-end", gap: 8 }}>
      <button className="btn sm" disabled={busy} onClick={() => go("denied", "Continue without it: mock it or skip.")}>Continue without it</button>
      <button className="btn sm pri" disabled={busy || !/^https:\/\//.test(url)} onClick={() => go("approved", undefined, { url, token })}>Connect</button>
    </div>
    <div className="hint" style={{ marginTop: 8 }}>The token never reaches the model. V-Pie hands it to the MCP connector at call time.</div>
  </div>;

  if (item.kind === "question") return <div style={{ marginTop: 10 }}>
    {(d.options ?? []).length > 0 && <div className="picks" style={{ marginBottom: 8 }}>
      {d.options.map((o: string) => <button key={o} className="pick" disabled={busy} onClick={() => go("answered", o)}>{o}</button>)}</div>}
    <form className="row" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (note.trim()) go("answered", note.trim()); }}>
      <input className="in" placeholder={`Answer ${name(item.agent)}…`} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn sm pri" disabled={busy || !note.trim()}>Answer</button>
      <button type="button" className="btn sm" disabled={busy} onClick={() => go("dismissed")}>Skip</button>
    </form>
  </div>;

  if (item.kind === "mention") return <form className="row" style={{ gap: 8, marginTop: 10 }} onSubmit={async (e) => {
    e.preventDefault(); if (!note.trim()) return;
    setBusy(true);
    await post("/api/posts", { squadId: item.squadId, text: `@${name(item.agent)} ${note.trim()}` }).catch((x) => setErr(x.message));
    await go("answered", note.trim()); toast(`Replied to ${name(item.agent)}`);
  }}>
    <input className="in" placeholder={`Reply to ${name(item.agent)}…`} value={note} onChange={(e) => setNote(e.target.value)} />
    <button className="btn sm pri" disabled={busy || !note.trim()}>Reply</button>
    <button type="button" className="btn sm" disabled={busy} onClick={() => go("dismissed")}>Dismiss</button>
  </form>;

  const isBudget = item.kind === "budget";
  return <div style={{ marginTop: 10 }}>
    {!full && d.command && <div className="toolcard">{d.machine && <span className="k">{d.target ?? d.machine}</span>}<span className="k">$</span> {d.command}</div>}
    {!full && d.path && <div className="toolcard"><span className="k">write</span> {d.path}</div>}
    {!full && (d.policyReason || d.reason) && <div className="hint" style={{ marginTop: 6 }}>{d.reason ? `${name(item.agent)}: “${d.reason}” · ` : ""}{d.policyReason}</div>}
    {err && <div className="err-box" style={{ marginTop: 8 }}>{err}</div>}
    {denying ? <form className="row" style={{ gap: 8, marginTop: 10 }} onSubmit={(e) => { e.preventDefault(); go("denied", note.trim() || undefined); }}>
      <input autoFocus className="in" placeholder="Why? The agent sees this note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn sm danger" disabled={busy}>Deny</button>
      <button type="button" className="btn sm" onClick={() => setDenying(false)}>Back</button>
    </form> : <div className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
      <button className="btn sm pri" disabled={busy} onClick={() => go("approved")}><Icon name="check" size={13} />{isBudget ? "Raise budget & continue" : "Approve once"}</button>
      {!isBudget && d.taskId && d.command && <button className="btn sm" disabled={busy} onClick={() => go("approved", undefined, { scope: "task" })}>Approve for this task</button>}
      <button className="btn sm" style={{ marginLeft: "auto" }} disabled={busy} onClick={() => setDenying(true)}>{isBudget ? "Stop agent" : "Deny with note"}</button>
    </div>}
  </div>;
}

/** Plug looks the service up in the connector catalog and offers a one-click sign-in. */
function PlugSuggest({ service, onConnected }: { service: string; onConnected: (url: string) => void }) {
  const [m, setM] = useState<McpServer | null | undefined>(undefined);
  useEffect(() => { if (service) api<McpServer | null>(`/api/mcp/best?service=${encodeURIComponent(service)}`).then(setM).catch(() => setM(null)); }, [service]);
  const c = useConnect(service.toLowerCase().replace(/[^a-z0-9-]/g, ""), m?.remote?.url ?? "", m?.website, () => m?.remote && onConnected(m.remote.url));
  if (!m?.remote) return null;
  return <div style={{ marginTop: 10, padding: "10px 12px", border: "1px solid var(--acc-b)", background: "var(--acc-s)", borderRadius: 9 }}>
    <div className="hint" style={{ marginBottom: 8 }}>Plug found <b style={{ color: "var(--ink)" }}>{m.name}</b> in the connector catalog · <span className="mono">{m.remote.url}</span></div>
    <ConnectSteps c={c} label={m.name} />
  </div>;
}

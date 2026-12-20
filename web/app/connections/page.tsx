"use client";
import { useState } from "react";
import { InboxActions } from "@/components/InboxActions";
import { ago, Avatar, Empty, Modal, Rich, ServiceTile, Top, useNames, since } from "@/components/ui";
import { del, post, type InboxItem } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Conn = { name: string; url: string | null; status: "pending" | "connected" | "denied"; requestedBy: string; reason: string; ts: number; hasToken: boolean; access: string[] | null; calls: number; lastUsed: number | null };
type CatalogItem = { name: string; title: string; use: string };
const pretty = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);

export default function ConnectionsPage() {
  const { agents, toast } = useStore();
  const name = useNames();
  const { data: conns, reload } = useApi<Conn[]>("/api/connections", (e) => e.type.startsWith("connection.") || e.type === "mcp.call" || e.type.startsWith("inbox."));
  const { data: inbox } = useApi<InboxItem[]>("/api/inbox?status=pending", (e) => e.type.startsWith("inbox."));
  const { data: catalog } = useApi<CatalogItem[]>("/api/connections/catalog");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const requests = (inbox ?? []).filter((i) => i.kind === "connection");
  const connected = (conns ?? []).filter((c) => c.status === "connected" && (!q || c.name.includes(q.toLowerCase())));
  const llm = agents.filter((a) => a.kind === "llm");
  const have = new Set((conns ?? []).filter((c) => c.status !== "denied").map((c) => c.name));
  const suggest = (catalog ?? []).filter((c) => !have.has(c.name) && (!q || `${c.name} ${c.use}`.includes(q.toLowerCase()))).slice(0, q ? 10 : 4);

  const toggle = async (c: Conn, agent: string) => {
    const cur = c.access ?? llm.map((a) => a.id);
    const next = cur.includes(agent) ? cur.filter((a) => a !== agent) : [...cur, agent];
    await post(`/api/connections/${c.name}/access`, { agents: next.length === llm.length ? null : next });
    reload();
  };
  return <>
    <Top title="Connections" sub={<>MCP servers & tools the squad can use · managed by <span className="tag">@Plug</span></>}>
      <input className="in" style={{ width: 260 }} placeholder="Search connections…" value={q} onChange={(e) => setQ(e.target.value)} />
      <button className="btn pri" onClick={() => setAdding("")}>+ Add server</button>
    </Top>
    <div className="page"><div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 20, alignItems: "start" }}>
      <div className="col">
        <div className="sec-t" style={{ marginBottom: 0 }}>Requests from your agents {!!requests.length && <span className="badge hot" style={{ marginLeft: 0 }}>{requests.length}</span>}</div>
        {requests.map((r, i) => <div key={r.id} className="card pad" style={i === 0 ? { borderColor: "#FDBA74", boxShadow: "0 0 0 3px var(--coral-s)" } : undefined}>
          <div className="row"><Avatar id="plug" size="sm" /><b>Plug</b><span className="muted" style={{ fontSize: 12 }}>asked {since(r.ts)} · for {r.squadTitle}</span>
            <span className="chip c-coral" style={{ marginLeft: "auto" }}>blocking {name(r.detail?.requestedBy ?? r.agent)}</span></div>
          <div className="row" style={{ margin: "12px 0" }}><ServiceTile name={r.detail?.service ?? "service"} /><div><b style={{ fontSize: 15 }}>Connect {pretty(r.detail?.service ?? "")}</b>
            <div className="hint">Remote MCP server · token stays in V-Pie</div></div></div>
          <div style={{ background: "#FAFAFA", borderRadius: 8, padding: "10px 12px", fontSize: 12.5, lineHeight: 1.6, marginBottom: 12 }}>
            <b>Why:</b> <Rich text={`@${name(r.detail?.requestedBy ?? r.agent)} needs it: ${r.detail?.reason ?? r.title}`} /><br /><b>Capability:</b> {r.detail?.capability ?? "—"}</div>
          <InboxActions item={r} onDone={reload} full />
        </div>)}
        {!requests.length && <div className="card pad hint">No pending requests. When an agent needs a tool the squad doesn't have, Plug asks here and in your Inbox.</div>}
        <div className="sec-t" style={{ marginBottom: 0, marginTop: 8 }}>Connected <span className="badge" style={{ marginLeft: 0, color: "var(--green)" }}>{connected.length}</span></div>
        <div className="card">{connected.map((c) => <div key={c.name} className="row" style={{ padding: "12px 14px", borderBottom: "1px solid var(--line2)" }}>
          <ServiceTile name={c.name} /><div style={{ flex: 1, minWidth: 0 }}><b>{pretty(c.name)}</b>
            <div className="hint" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.url ?? "no url"} · {c.access ? `used by ${c.access.map(name).join(", ") || "nobody"}` : "every agent"} · {c.calls} calls{c.lastUsed ? ` · last ${since(c.lastUsed)}` : ""}</div></div>
          <span className={`chip ${c.calls && c.lastUsed && Date.now() - c.lastUsed < 86_400_000 ? "c-green" : "c-amber"}`}>{c.calls && c.lastUsed && Date.now() - c.lastUsed < 86_400_000 ? "healthy" : "idle"}</span>
          <button className="btn sm ghost danger" onClick={async () => { if (confirm(`Disconnect ${c.name}?`)) { await del(`/api/connections/${c.name}`); reload(); toast(`${pretty(c.name)} disconnected`); } }}>Remove</button>
        </div>)}{!connected.length && <Empty title="Nothing connected">Add an MCP server, or wait for Plug to ask when a task needs one.</Empty>}</div>
      </div>
      <div className="col">
        <div className="sec-t" style={{ marginBottom: 0 }}>Who can use what</div>
        <div className="card pad">{connected.length ? <>
          <table className="tbl"><thead><tr><th style={{ background: "#fff" }} />{connected.map((c) => <th key={c.name} style={{ background: "#fff", textAlign: "center" }}>{pretty(c.name)}</th>)}</tr></thead><tbody>
            {llm.map((a) => <tr key={a.id}><td><div className="row" style={{ gap: 7 }}><Avatar id={a.id} size="xs" /><b>{a.name}</b></div></td>
              {connected.map((c) => { const on = !c.access || c.access.includes(a.id); return <td key={c.name} style={{ textAlign: "center" }}>
                <button className={`chip ${on ? "c-acc" : "c-out"}`} style={{ cursor: "pointer" }} onClick={() => toggle(c, a.id)}>{on ? "allowed" : "—"}</button></td>; })}</tr>)}
          </tbody></table>
          <div className="hint" style={{ marginTop: 8 }}>Click to allow or block. Agents only get MCP servers they're allowed to use, and only while Governance → MCP tools is not set to Block.</div></>
          : <div className="hint">Connect a server to set who can use it.</div>}</div>
        <div className="sec-t" style={{ marginBottom: 0 }}>{q ? "From the catalog" : "Plug suggests"}</div>
        <div className="grid2" style={{ gap: 10 }}>{suggest.map((c) => <button key={c.name} className="card pad row" style={{ textAlign: "left" }} onClick={() => setAdding(c.name)}>
          <ServiceTile name={c.name} /><div><b>{c.title}</b><div className="hint">{c.use}</div></div></button>)}</div>
        <div className="card pad" style={{ background: "#FAFAFA", fontSize: 12.5, lineHeight: 1.55 }}><b>Secrets never reach the model.</b> Tokens are stored by V-Pie and attached to the MCP request at the tool-call boundary, so agents see the tool, never the key.</div>
      </div>
    </div></div>
    {adding !== null && <AddServer preset={adding} onClose={() => setAdding(null)} onDone={() => { setAdding(null); reload(); toast("Connected"); }} />}
  </>;
}

function AddServer({ preset, onClose, onDone }: { preset: string; onClose: () => void; onDone: () => void }) {
  const [n, setN] = useState(preset); const [url, setUrl] = useState(""); const [token, setToken] = useState(""); const [err, setErr] = useState("");
  const save = async () => { setErr(""); try { await post("/api/connections", { name: n.toLowerCase().trim(), url: url.trim(), token: token.trim() || undefined }); onDone(); } catch (e) { setErr((e as Error).message); } };
  return <Modal title="Add an MCP server" onClose={onClose} foot={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn pri" onClick={save}>Connect</button></>}>
    <div className="field"><label className="lb">Name</label><input className="in" value={n} onChange={(e) => setN(e.target.value)} placeholder="stripe" /></div>
    <div className="field"><label className="lb">Server URL <span className="muted">(remote MCP, https)</span></label><input className="in" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.stripe.com" /></div>
    <div className="field"><label className="lb">Token <span className="muted">(optional)</span></label><input className="in" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Stored by V-Pie, never shown to agents" /></div>
    {err && <div className="err-box">{err}</div>}
  </Modal>;
}

"use client";
import { useEffect, useState } from "react";
import { ConnectModal, ConnectSteps, SOURCE_LABEL, useConnect, type McpServer } from "@/components/Connect";
import { InboxActions } from "@/components/InboxActions";
import { ago, Avatar, Empty, Modal, Rich, ServiceTile, Top, useNames, since } from "@/components/ui";
import { api, del, post, type InboxItem } from "@/lib/api";
import { num } from "@/components/ui";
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
  const [tab, setTab] = useState<"mine" | "browse">("mine");
  useEffect(() => { if (new URLSearchParams(window.location.search).get("browse")) setTab("browse"); }, []);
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
      <div className="seg"><button className={tab === "mine" ? "on" : ""} onClick={() => setTab("mine")}>Your connections · {connected.length}</button>
        <button className={tab === "browse" ? "on" : ""} onClick={() => setTab("browse")}>Browse connectors</button></div>
      {tab === "mine" && <input className="in" style={{ width: 220 }} placeholder="Search connections…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <button className="btn pri" onClick={() => setAdding("")}>+ Add by URL</button>
    </Top>
    {tab === "browse" ? <Browse onChanged={reload} /> : <div className="page"><div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 20, alignItems: "start" }}>
      <div className="col">
        <div className="sec-t" style={{ marginBottom: 0 }}>Requests from your agents {!!requests.length && <span className="badge hot" style={{ marginLeft: 0 }}>{requests.length}</span>}</div>
        {requests.map((r, i) => <div key={r.id} className="card pad" style={i === 0 ? { borderColor: "#FDBA74", boxShadow: "0 0 0 3px var(--coral-s)" } : undefined}>
          <div className="row"><Avatar id="plug" size="sm" /><b>Plug</b><span className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>asked {since(r.ts)} · for {r.squadTitle}</span>
            <span className="chip c-coral" style={{ marginLeft: "auto" }}>blocking {name(r.detail?.requestedBy ?? r.agent)}</span></div>
          <div className="row" style={{ margin: "12px 0" }}><ServiceTile name={r.detail?.service ?? "service"} /><div><b style={{ fontSize: "calc(15px * var(--fs, 1))" }}>Connect {pretty(r.detail?.service ?? "")}</b>
            <div className="hint">Remote MCP server · token stays in V-Pie</div></div></div>
          <div style={{ background: "var(--bg)", borderRadius: 8, padding: "10px 12px", fontSize: "calc(12.5px * var(--fs, 1))", lineHeight: 1.6, marginBottom: 12 }}>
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
          <table className="tbl"><thead><tr><th style={{ background: "var(--card)" }} />{connected.map((c) => <th key={c.name} style={{ background: "var(--card)", textAlign: "center" }}>{pretty(c.name)}</th>)}</tr></thead><tbody>
            {llm.map((a) => <tr key={a.id}><td><div className="row" style={{ gap: 7 }}><Avatar id={a.id} size="xs" /><b>{a.name}</b></div></td>
              {connected.map((c) => { const on = !c.access || c.access.includes(a.id); return <td key={c.name} style={{ textAlign: "center" }}>
                <button className={`chip ${on ? "c-acc" : "c-out"}`} style={{ cursor: "pointer" }} onClick={() => toggle(c, a.id)}>{on ? "allowed" : "—"}</button></td>; })}</tr>)}
          </tbody></table>
          <div className="hint" style={{ marginTop: 8 }}>Click to allow or block. Agents only get MCP servers they're allowed to use, and only while Governance → MCP tools is not set to Block.</div></>
          : <div className="hint">Connect a server to set who can use it.</div>}</div>
        <div className="sec-t" style={{ marginBottom: 0 }}>{q ? "From the catalog" : "Plug suggests"}<button className="link r" onClick={() => setTab("browse")}>Browse all connectors →</button></div>
        <div className="grid2" style={{ gap: 10 }}>{suggest.map((c) => <button key={c.name} className="card pad row" style={{ textAlign: "left" }} onClick={() => setAdding(c.name)}>
          <ServiceTile name={c.name} /><div><b>{c.title}</b><div className="hint">{c.use}</div></div></button>)}</div>
        <div className="card pad" style={{ background: "var(--bg)", fontSize: "calc(12.5px * var(--fs, 1))", lineHeight: 1.55 }}><b>Secrets never reach the model.</b> Tokens are stored by V-Pie and attached to the MCP request at the tool-call boundary, so agents see the tool, never the key.</div>
      </div>
    </div></div>}
    {adding !== null && <AddServer preset={adding} onClose={() => setAdding(null)} onDone={() => { setAdding(null); reload(); toast("Connected"); }} />}
  </>;
}

function AddServer({ preset, onClose, onDone }: { preset: string; onClose: () => void; onDone: () => void }) {
  const [n, setN] = useState(preset); const [url, setUrl] = useState("");
  const name = n.toLowerCase().trim().replace(/[^a-z0-9-]/g, "");
  const c = useConnect(name, url.trim(), undefined, onDone);
  const ready = !!name && /^https:\/\//.test(url.trim());
  return <Modal title="Add an MCP server by URL" onClose={onClose} foot={<button className="btn" onClick={onClose}>Close</button>}>
    <div className="field"><label className="lb">Name</label><input className="in" value={n} onChange={(e) => setN(e.target.value)} placeholder="stripe" disabled={c.phase.s !== "idle"} /></div>
    <div className="field"><label className="lb">Server URL <span className="muted">(remote MCP, https)</span></label><input className="in" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://mcp.stripe.com" disabled={c.phase.s !== "idle"} /></div>
    {ready ? <ConnectSteps c={c} label={n || "server"} /> : <div className="hint">V-Pie checks how the server signs in: your browser for OAuth, or a token if it uses one.</div>}
  </Modal>;
}

type McpPage = { total: number; catalogSize: number; fetchedAt: string; items: McpServer[] };
type McpCat = { id: string; label: string; count: number };

/** The connector catalog: every MCP server from the official MCP Registry, Claude Marketplaces, Docker and mcpservers.org. */
function Browse({ onChanged }: { onChanged: () => void }) {
  const { toast } = useStore();
  const [q, setQ] = useState(""); const [dq, setDq] = useState("");
  const [cat, setCat] = useState(""); const [kind, setKind] = useState("remote"); const [src, setSrc] = useState("");
  const [page, setPage] = useState<McpPage | null>(null); const [offset, setOffset] = useState(0); const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<McpServer | null>(null); const [more, setMore] = useState(false);
  const { data: cats } = useApi<McpCat[]>("/api/mcp/categories");
  const { data: info } = useApi<{ counts: Record<string, number>; fetchedAt: string; count: number; skipped: { bulk: number; publishers: number } | null }>("/api/mcp/sources");
  useEffect(() => { const t = setTimeout(() => setDq(q), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setOffset(0); }, [dq, cat, kind, src]);
  useEffect(() => {
    setLoading(true);
    api<McpPage>(`/api/mcp/catalog?q=${encodeURIComponent(dq)}&category=${encodeURIComponent(cat)}&kind=${kind}&source=${src}&offset=${offset}`)
      .then((p) => setPage((cur) => offset && cur ? { ...p, items: [...cur.items, ...p.items] } : p)).finally(() => setLoading(false));
  }, [dq, cat, kind, src, offset]);
  const shown = (cats ?? []).slice(0, 10), rest = (cats ?? []).slice(10), restOn = rest.find((c) => c.id === cat);
  return <div className="page skx">
    <div className="skx-hero">
      <div className="skx-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input autoFocus placeholder={`Search ${info ? num(info.count) : ""} connectors: GitHub, Stripe, Notion, Postgres…`} value={q} onChange={(e) => setQ(e.target.value)} />
        {q && <button className="skx-x" onClick={() => setQ("")} aria-label="Clear search">×</button>}
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind"><option value="remote">Remote (connect now)</option><option value="">All</option><option value="local">Runs locally</option></select>
        <select value={src} onChange={(e) => setSrc(e.target.value)} aria-label="Directory"><option value="">Every directory</option>{Object.entries(SOURCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <div className="skx-cats">
        <button className={!cat ? "on" : ""} onClick={() => setCat("")}>All</button>
        {shown.map((c) => <button key={c.id} className={cat === c.id ? "on" : ""} onClick={() => setCat(c.id)}>{c.label}<small>{num(c.count)}</small></button>)}
        {rest.length > 0 && <span style={{ position: "relative" }}>
          <button className={restOn ? "on" : ""} onClick={() => setMore((v) => !v)}>{restOn ? restOn.label : `${rest.length} more`} ▾</button>
          {more && <div className="menu" style={{ left: "auto", right: 0, width: 250 }}>{rest.map((c) => <button key={c.id} onClick={() => { setCat(c.id); setMore(false); }} style={{ display: "flex", width: "100%" }}>{c.label}<span className="muted" style={{ marginLeft: "auto" }}>{num(c.count)}</span></button>)}</div>}
        </span>}
      </div>
      <div className="skx-note">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
        Connect signs you in on the service's own page (OAuth) or asks for a token. Tokens stay on this computer, encrypted; agents only see the tools.
      </div>
    </div>
    <div className="skx-h"><b>{dq ? `Results for “${dq}”` : cat ? cats?.find((c) => c.id === cat)?.label : "Popular connectors"}</b><span className="muted">{page ? `${num(page.total)} servers` : ""}</span></div>
    <div className="conn-grid">{page?.items.map((s) => <button key={s.id} className="conn-card" onClick={() => setOpen(s)}>
      <div className="row" style={{ gap: 10, flexWrap: "nowrap" }}><ServiceTile name={s.connName} />
        <div style={{ minWidth: 0, flex: 1 }}><b className="conn-n">{s.name}</b><div className="muted mono conn-id">{s.id.replace(/^(cm|list|docker):/, "")}</div></div>
        {s.connected ? <span className="chip c-green">Connected</span> : s.remote ? <span className="conn-go">Connect</span> : <span className="chip c-amber">Local</span>}</div>
      <div className="conn-d">{s.description}</div>
      <div className="conn-f">{s.stars > 0 && <span>★ {num(s.stars)}</span>}{s.pulls > 0 && <span>↓ {num(s.pulls)}</span>}
        <span className="conn-src">{s.sources.map((x) => SOURCE_LABEL[x]).join(" · ")}</span></div>
    </button>)}</div>
    {page && !page.items.length && <Empty title="No connectors match">Try another word, or switch to All to include servers that run locally.</Empty>}
    {page && page.items.length < page.total && <div style={{ textAlign: "center", marginTop: 16 }}>
      <button className="btn" disabled={loading} onClick={() => setOffset(page.items.length)}>{loading ? "Loading…" : `Show more · ${num(page.total - page.items.length)} left`}</button></div>}
    {info && <div className="hint" style={{ marginTop: 22, textAlign: "center", lineHeight: 1.7 }}>
      {num(info.count)} servers merged from the <a className="tag" href="https://registry.modelcontextprotocol.io/" target="_blank" rel="noreferrer">MCP Registry</a> ({num(info.counts.registry ?? 0)}, the registry GitHub's github.com/mcp draws from),
      {" "}<a className="tag" href="https://claudemarketplaces.com/mcp" target="_blank" rel="noreferrer">Claude Marketplaces</a> ({num(info.counts.claudemarketplaces ?? 0)}), <a className="tag" href="https://hub.docker.com/mcp" target="_blank" rel="noreferrer">Docker MCP Catalog</a> ({num(info.counts.docker ?? 0)})
      {" "}and <a className="tag" href="https://mcpservers.org/" target="_blank" rel="noreferrer">mcpservers.org</a> ({num(info.counts.mcpservers ?? 0)}) · fetched {new Date(info.fetchedAt).toLocaleDateString()}
      {info.skipped?.bulk ? ` · ${num(info.skipped.bulk)} auto-generated entries from ${info.skipped.publishers} bulk publishers left out` : ""} · servers belong to their authors.</div>}
    {open && <ConnectModal server={open} onClose={() => setOpen(null)} onDone={() => { onChanged(); toast(`${open.name} connected`); setPage((p) => p && { ...p, items: p.items.map((x) => x.id === open.id ? { ...x, connected: true } : x) }); }} />}
  </div>;
}

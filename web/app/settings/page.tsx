"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export default function SettingsPage() {
  const [keys, setKeys] = useState<any[]>([]), [mode, setMode] = useState(""), [models, setModels] = useState<any[]>([]), [conns, setConns] = useState<any[]>([]);
  const [label, setLabel] = useState(""), [key, setKey] = useState(""), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [c, setC] = useState({ name: "", url: "", token: "" });
  const load = () => {
    api("/api/settings/keys").then((r) => { setKeys(r.keys); setMode(r.mode); });
    api("/api/models").then(setModels); api("/api/connections").then(setConns);
  };
  useEffect(load, []);
  const addKey = async () => {
    setBusy(true); setMsg(null);
    try { const r = await api("/api/settings/keys", { method: "POST", body: { provider: "anthropic", label, key } });
      setKey(""); setLabel(""); setMsg({ ok: true, text: `Key saved. Found ${r.models.length} models.` }); load(); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  const refresh = async () => { setBusy(true); try { setModels(await api("/api/models/refresh", { method: "POST" })); setMsg({ ok: true, text: "Models refreshed." }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); } };
  const addConn = async () => { try { setConns(await api("/api/connections", { method: "POST", body: c })); setC({ name: "", url: "", token: "" }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } };

  return <>
    <div className="top"><h1>Models & keys</h1><span className="sub">Add a provider key, fetch the models it can use, then pick a model per agent.</span></div>
    <div className="page" style={{ maxWidth: 980 }}>
      <div className="card pad">
        <div className="sec">API keys <span className={`chip ${mode === "mock" ? "warn" : "ok"}`}>{mode === "mock" ? "mock mode: agents are scripted, no cost" : mode === "env" ? "live · key from environment" : "live · key from this page"}</span></div>
        <div className="row">
          <select className="input" style={{ width: 160 }} defaultValue="anthropic"><option value="anthropic">Anthropic</option></select>
          <input className="input" style={{ width: 200 }} placeholder="Label (e.g. Personal)" value={label} onChange={(e) => setLabel(e.target.value)} />
          <input className="input" type="password" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="btn primary" disabled={busy || key.length < 20} onClick={addKey}>{busy ? "Checking…" : "Save & fetch models"}</button>
        </div>
        {msg && <div className={msg.ok ? "sub" : "err-msg"} style={{ marginTop: 8, color: msg.ok ? "var(--ok)" : undefined }}>{msg.text}</div>}
        <div className="sub" style={{ marginTop: 8 }}>Keys are encrypted at rest (AES-256-GCM), never shown again and never put into prompts. Saving a key switches agents from mock to live.</div>
        {keys.length > 0 && <table className="tbl" style={{ marginTop: 12 }}><thead><tr><th>Provider</th><th>Label</th><th>Key</th><th>Added</th><th></th></tr></thead><tbody>
          {keys.map((k) => <tr key={k.id}><td>{k.provider}</td><td>{k.label}</td><td className="mono">••••{k.last4}</td><td>{new Date(k.createdAt).toLocaleDateString()}</td>
            <td style={{ textAlign: "right" }}><button className="btn sm" onClick={async () => { await api(`/api/settings/keys/${k.id}`, { method: "DELETE" }); load(); }}>Remove</button></td></tr>)}</tbody></table>}
      </div>
      <div className="card pad">
        <div className="sec">Available models <span className="grow" /><button className="btn sm" disabled={busy || mode === "mock"} onClick={refresh}>Refresh</button></div>
        {models.length === 0 ? <div className="sub">No models fetched yet. Add a key above; the list comes straight from the provider's Models API.</div>
          : <table className="tbl"><thead><tr><th>Model id</th><th>Name</th><th>Context window</th></tr></thead><tbody>
            {models.map((m) => <tr key={m.id}><td className="mono">{m.id}</td><td>{m.displayName}</td><td>{m.maxInputTokens ? `${(m.maxInputTokens / 1000).toLocaleString()}k` : "–"}</td></tr>)}</tbody></table>}
      </div>
      <div className="card pad">
        <div className="sec">MCP connections <span className="sub" style={{ fontWeight: 400 }}>Plug requests these during builds; you can also add them here</span></div>
        <div className="row">
          <input className="input" style={{ width: 160 }} placeholder="name (e.g. github)" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
          <input className="input" placeholder="https://… MCP server URL" value={c.url} onChange={(e) => setC({ ...c, url: e.target.value })} />
          <input className="input" style={{ width: 220 }} type="password" placeholder="token (optional)" value={c.token} onChange={(e) => setC({ ...c, token: e.target.value })} />
          <button className="btn" disabled={!c.name || !c.url} onClick={addConn}>Add</button>
        </div>
        {conns.length > 0 && <table className="tbl" style={{ marginTop: 12 }}><thead><tr><th>Name</th><th>URL</th><th>Status</th><th>Requested by</th><th></th></tr></thead><tbody>
          {conns.map((x) => <tr key={x.name}><td><b>{x.name}</b></td><td className="mono">{x.url ?? "–"}</td>
            <td><span className={`chip ${x.status === "connected" ? "ok" : x.status === "pending" ? "warn" : ""}`}>{x.status}</span></td><td>{x.requestedBy}</td>
            <td style={{ textAlign: "right" }}><button className="btn sm" onClick={async () => { await api(`/api/connections/${x.name}`, { method: "DELETE" }); load(); }}>Remove</button></td></tr>)}</tbody></table>}
      </div>
    </div>
  </>;
}

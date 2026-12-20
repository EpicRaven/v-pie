"use client";
import { useState } from "react";
import { modelLabel, Top } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

export default function SettingsPage() {
  const { data: k, reload } = useApi<{ keys: { id: string; provider: string; label: string; last4: string; createdAt: number }[]; mode: string }>("/api/settings/keys");
  const { data: models, setData: setModels } = useApi<any[]>("/api/models");
  const { agents, reloadAgents } = useStore();
  const [label, setLabel] = useState(""); const [key, setKey] = useState(""); const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const mode = k?.mode ?? "";
  const addKey = async () => {
    setBusy(true); setMsg(null);
    try { const r = await post("/api/settings/keys", { provider: "anthropic", label, key }); setKey(""); setLabel(""); setMsg({ ok: true, text: `Key saved. Found ${r.models?.length ?? 0} models.` }); reload(); setModels(r.models ?? models); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); }
  };
  const refresh = async () => { setBusy(true); try { setModels(await post("/api/models/refresh")); setMsg({ ok: true, text: "Models refreshed." }); } catch (e) { setMsg({ ok: false, text: (e as Error).message }); } finally { setBusy(false); } };
  const llm = agents.filter((a) => a.kind === "llm");
  return <>
    <Top title="Models & Keys" sub="Add a provider key, fetch the models it can use, then pick a model per agent" />
    <div className="page"><div className="col" style={{ maxWidth: 980 }}>
      <div className="card pad">
        <div className="sec-t">API keys <span className={`chip ${mode === "mock" ? "c-amber" : "c-green"}`}>{mode === "mock" ? "Demo mode: agents are scripted, no cost" : mode === "env" ? "Live · key from environment" : "Live · key from this page"}</span></div>
        <div className="row">
          <select className="in" style={{ width: 140 }} defaultValue="anthropic"><option value="anthropic">Anthropic</option></select>
          <input className="in" style={{ width: 180 }} placeholder="Label (e.g. Personal)" value={label} onChange={(e) => setLabel(e.target.value)} />
          <input className="in" type="password" placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} />
          <button className="btn pri" style={{ whiteSpace: "nowrap" }} disabled={busy || key.length < 20} onClick={addKey}>{busy ? "Checking…" : "Save & fetch models"}</button>
        </div>
        {msg && <div className={msg.ok ? "hint ok" : "err-box"} style={{ marginTop: 8 }}>{msg.text}</div>}
        <div className="hint" style={{ marginTop: 8 }}>Keys are encrypted at rest (AES-256-GCM), never shown again and never put into prompts. Saving a key switches agents from demo to live.</div>
        {!!k?.keys.length && <table className="tbl" style={{ marginTop: 12 }}><thead><tr><th>Provider</th><th>Label</th><th>Key</th><th>Added</th><th /></tr></thead><tbody>
          {k.keys.map((x) => <tr key={x.id}><td>{x.provider}</td><td>{x.label}</td><td className="mono">••••{x.last4}</td><td>{new Date(x.createdAt).toLocaleDateString()}</td>
            <td style={{ textAlign: "right" }}><button className="btn sm danger" onClick={async () => { await del(`/api/settings/keys/${x.id}`); reload(); }}>Remove</button></td></tr>)}</tbody></table>}
      </div>
      <div className="card pad">
        <div className="sec-t">Model per agent <span className="r">changing a model creates a new agent version</span></div>
        <table className="tbl"><thead><tr><th>Agent</th><th>Role</th><th>Model</th><th>Effort</th></tr></thead><tbody>
          {llm.map((a) => <tr key={a.id}><td><b>{a.name}</b></td><td className="ink2">{a.role}</td>
            <td><select className="in" style={{ padding: "4px 8px" }} value={a.model} onChange={async (e) => { await patch(`/api/agents/${a.id}`, { model: e.target.value }); reloadAgents(); }}>
              {[...new Set([a.model, "claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", ...(models ?? []).map((m) => m.id)])].map((m) => <option key={m} value={m}>{modelLabel(m)}</option>)}</select></td>
            <td><select className="in" style={{ padding: "4px 8px" }} value={a.effort} onChange={async (e) => { await patch(`/api/agents/${a.id}`, { effort: e.target.value }); reloadAgents(); }}>
              {["low", "medium", "high"].map((x) => <option key={x}>{x}</option>)}</select></td></tr>)}</tbody></table>
      </div>
      <div className="card pad">
        <div className="sec-t">Available models <button className="btn sm" style={{ marginLeft: "auto" }} disabled={busy || mode === "mock"} onClick={refresh}>Refresh</button></div>
        {!models?.length ? <div className="hint">No models fetched yet. Add a key above; the list comes straight from the provider's Models API.</div>
          : <table className="tbl"><thead><tr><th>Model id</th><th>Name</th><th>Context window</th></tr></thead><tbody>
            {models.map((m) => <tr key={m.id}><td className="mono">{m.id}</td><td>{m.displayName ?? m.display_name}</td><td>{(m.maxInputTokens ?? m.max_input_tokens) ? `${((m.maxInputTokens ?? m.max_input_tokens) / 1000).toLocaleString()}k` : "—"}</td></tr>)}</tbody></table>}
      </div>
    </div></div>
  </>;
}

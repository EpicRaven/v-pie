"use client";
import { DisplaySettings } from "@/components/DisplaySettings";
import { useMemo, useState } from "react";
import { Modal, modelLabel, Top } from "@/components/ui";
import { ModelPicker } from "@/components/ModelPicker";
import { ModelBrowser } from "@/components/ModelBrowser";
import type { ModelInfo } from "@/lib/models";
import { del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Kind = "anthropic" | "openai" | "anthropic-compatible";
type Preset = { id: string; name: string; kind: Kind; group: string; baseUrl: string; keyUrl?: string; needsKey: boolean; note?: string };
type Key = { id: string; preset: string; kind: Kind; label: string; baseUrl: string | null; last4: string; priceIn: number | null; priceOut: number | null; createdAt: number; models: number };
type Model = ModelInfo;

const GROUPS = ["Frontier labs", "Fast inference", "Routers & hubs", "Cloud", "Run locally", "Custom"];
const KIND_LABEL: Record<Kind, string> = { anthropic: "Native", openai: "OpenAI-compatible", "anthropic-compatible": "Anthropic-compatible" };
const CLAUDE = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
const mono = (name: string) => name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

function AddProvider({ preset, onClose, onDone }: { preset: Preset; onClose: () => void; onDone: (msg: string) => void }) {
  const [f, setF] = useState({ label: preset.name, baseUrl: preset.baseUrl, key: "", priceIn: "", priceOut: "" });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const local = preset.group === "Run locally";
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const r = await post<{ found: number; warning?: string }>("/api/settings/keys", { preset: preset.id, label: f.label, key: f.key, baseUrl: f.baseUrl,
        priceIn: f.priceIn === "" ? null : Number(f.priceIn), priceOut: f.priceOut === "" ? null : Number(f.priceOut) });
      onDone(r.warning ?? `${f.label} added · ${r.found} model${r.found === 1 ? "" : "s"} found`);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return <Modal title={<span className="row" style={{ gap: 10 }}><span className="pv-mono">{mono(preset.name)}</span>Add {preset.name}</span>} onClose={onClose}
    foot={<><button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn pri" disabled={busy || (preset.needsKey && f.key.trim().length < 8) || !f.baseUrl.startsWith("http")} onClick={save}>{busy ? "Checking…" : "Save & fetch models"}</button></>}>
    <div className="col" style={{ gap: 2 }}>
      {preset.note && <div className="hint" style={{ marginBottom: 8 }}>{preset.note}</div>}
      <div className="field"><label className="lb">Name</label><input className="in" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
      {preset.kind !== "anthropic" && <div className="field"><label className="lb">Base URL <span className="muted">({KIND_LABEL[preset.kind]})</span></label>
        <input className="in mono" value={f.baseUrl} onChange={(e) => setF({ ...f, baseUrl: e.target.value })} /></div>}
      <div className="field"><label className="lb">API key {!preset.needsKey && <span className="muted">(optional)</span>}
        {preset.keyUrl && <a className="link" style={{ marginLeft: 8, fontWeight: 500 }} href={preset.keyUrl} target="_blank" rel="noreferrer">Get a key ↗</a>}</label>
        <input className="in" type="password" autoComplete="off" placeholder={local ? "Not needed for a local server" : "Paste your key"} value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} /></div>
      {!local && <div className="field"><label className="lb">Price per million tokens, USD <span className="muted">(optional; lets budgets and the Wallet count this provider)</span></label>
        <div className="row" style={{ gap: 8 }}>
          <input className="in" type="number" min={0} step="0.01" placeholder="Input" value={f.priceIn} onChange={(e) => setF({ ...f, priceIn: e.target.value })} />
          <input className="in" type="number" min={0} step="0.01" placeholder="Output" value={f.priceOut} onChange={(e) => setF({ ...f, priceOut: e.target.value })} /></div></div>}
      {err && <div className="err-box">{err}</div>}
      <div className="hint" style={{ marginTop: 6 }}>Keys are encrypted on this device and never shown again or put into prompts.{preset.kind !== "anthropic" && " Agents on this provider use V-Pie's tools; MCP connectors and prompt-cache controls are Claude-only."}</div>
    </div>
  </Modal>;
}

function Prices({ k, onSaved }: { k: Key; onSaved: () => void }) {
  const [edit, setEdit] = useState(false); const [i, setI] = useState(String(k.priceIn ?? "")); const [o, setO] = useState(String(k.priceOut ?? ""));
  if (k.kind === "anthropic") return <span className="muted">built in</span>;
  if (!edit) return <button className="linkbtn" onClick={() => setEdit(true)}>{k.priceIn === null || k.priceOut === null ? <span style={{ color: "var(--amber)" }}>Set prices</span> : `$${k.priceIn} / $${k.priceOut}`}</button>;
  return <span className="row" style={{ gap: 4 }}>
    <input className="in sm-in" type="number" min={0} step="0.01" value={i} placeholder="in" onChange={(e) => setI(e.target.value)} />
    <input className="in sm-in" type="number" min={0} step="0.01" value={o} placeholder="out" onChange={(e) => setO(e.target.value)} />
    <button className="btn sm" onClick={async () => { await patch(`/api/settings/keys/${k.id}`, { priceIn: i === "" ? null : Number(i), priceOut: o === "" ? null : Number(o) }); setEdit(false); onSaved(); }}>Save</button></span>;
}

export default function SettingsPage() {
  const { toast, agents, reloadAgents } = useStore();
  const { data: k, reload } = useApi<{ keys: Key[]; mode: string; anthropic: boolean }>("/api/settings/keys");
  const { data: presets } = useApi<Preset[]>("/api/providers/presets");
  const { data: models, setData: setModels, reload: reloadModels } = useApi<Model[]>("/api/models");
  const [adding, setAdding] = useState<Preset | null>(null);
  const [busy, setBusy] = useState(""); const [q, setQ] = useState(""); const [all, setAll] = useState("");
  const [manual, setManual] = useState<Record<string, string>>({});
  const mode = k?.mode ?? "";
  const keys = k?.keys ?? [];
  const llm = agents.filter((a) => a.kind === "llm");
  const presetOf = (id: string) => presets?.find((p) => p.id === id);

  // Everything the pickers offer. Claude's defaults are always there, even before a key fetches the full list.
  const pickable = useMemo<Model[]>(() => {
    const ms = models ?? [];
    const claude = CLAUDE.filter((id) => !ms.some((m) => m.id === id)).map((id) => ({ id, provider: "anthropic", providerLabel: "Anthropic", displayName: modelLabel(id), maxInputTokens: 1_000_000, tools: true, vision: true, reasoning: true }));
    return [...claude, ...ms];
  }, [models]);
  const inUse = useMemo(() => new Set(llm.map((a) => a.model)), [llm]);
  const useFor = async (agentId: string, model: string) => {
    if (agentId === "*") { const r = await post<{ changed: number }>("/api/agents/use-model", { model }); toast(`${r.changed} agents now use ${modelLabel(model)}`); }
    else { await patch(`/api/agents/${agentId}`, { model }); toast(`${llm.find((a) => a.id === agentId)?.name} now uses ${modelLabel(model)}`); }
    reloadAgents();
  };

  const refresh = async (provider?: string) => {
    setBusy(provider ?? "all");
    try { setModels(await post("/api/models/refresh", provider ? { provider } : {})); toast("Models refreshed"); } catch (e) { toast((e as Error).message); } finally { setBusy(""); }
  };
  const shown = (presets ?? []).filter((p) => !q || `${p.name} ${p.group} ${KIND_LABEL[p.kind]}`.toLowerCase().includes(q.toLowerCase()));

  return <>
    <Top title="Models & Keys" sub="Connect any model provider, then pick a model for each agent" />
    <div className="page"><div className="col" style={{ maxWidth: 1080 }}>
      <div className="card pad">
        <div className="sec-t">Your providers <span className={`chip ${mode === "mock" ? "c-amber" : "c-green"}`}>{mode === "mock" ? "Demo mode: agents are scripted, no cost" : mode === "env" ? "Live · Anthropic key from environment" : "Live"}</span>
          {!!keys.length && <button className="btn sm" style={{ marginLeft: "auto" }} disabled={!!busy} onClick={() => refresh()}>{busy === "all" ? "Refreshing…" : "Refresh all models"}</button>}</div>
        {!keys.length ? <div className="hint">No providers yet. Pick one below. Until then V-Pie runs a scripted demo squad for free.</div>
          : <table className="tbl"><thead><tr><th>Provider</th><th>Endpoint</th><th>Key</th><th>Models</th><th>Price in / out <span className="muted">per 1M</span></th><th /></tr></thead><tbody>
            {keys.map((x) => <tr key={x.id}>
              <td><span className="row" style={{ gap: 8 }}><span className="pv-mono sm">{mono(presetOf(x.preset)?.name ?? x.label)}</span><span><b>{x.label}</b><div className="hint">{KIND_LABEL[x.kind]}</div></span></span></td>
              <td className="mono muted" style={{ fontSize: "calc(11.5px * var(--fs, 1))", maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }}>{x.baseUrl ?? "api.anthropic.com"}</td>
              <td className="mono">{x.last4 ? `••••${x.last4}` : <span className="muted">none</span>}</td>
              <td>{x.models}</td>
              <td><Prices k={x} onSaved={reload} /></td>
              <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                <button className="btn sm ghost" disabled={!!busy} onClick={() => refresh(x.id)}>{busy === x.id ? "…" : "Refresh"}</button>
                <button className="btn sm ghost danger" onClick={async () => { if (confirm(`Remove ${x.label}? Agents using its models will need another model.`)) { await del(`/api/settings/keys/${x.id}`); reload(); reloadModels(); } }}>Remove</button></td></tr>)}
          </tbody></table>}
      </div>

      <div className="card pad">
        <div className="sec-t">Add a provider <input className="in" style={{ marginLeft: "auto", width: 220, padding: "5px 10px" }} placeholder="Search providers…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {GROUPS.map((g) => { const ps = shown.filter((p) => p.group === g); return ps.length ? <div key={g} style={{ marginTop: 10 }}>
          <div className="pv-group">{g}</div>
          <div className="pv-grid">{ps.map((p) => { const n = keys.filter((x) => x.preset === p.id).length; return <button key={p.id} className={`pv-tile ${n ? "on" : ""}`} onClick={() => setAdding(p)}>
            <span className="pv-mono">{mono(p.name)}</span>
            <span style={{ minWidth: 0 }}><b>{p.name}</b><span className="hint" style={{ display: "block" }}>{n ? `Connected${n > 1 ? ` ×${n}` : ""}` : p.group === "Run locally" ? "On your computer · free" : KIND_LABEL[p.kind]}</span></span>
          </button>; })}</div></div> : null; })}
        <div className="hint" style={{ marginTop: 12 }}>Most providers speak the OpenAI Chat Completions format, so anything not listed works through <b>Custom (OpenAI-compatible)</b>.</div>
      </div>

      <div className="card pad">
        <div className="sec-t">Model per agent <span className="r">changing a model creates a new agent version</span></div>
        <div className="row pv-all">
          <span>Use one model for every agent</span>
          <ModelPicker models={pickable} value={all} onChange={setAll} inUse={inUse} width={320} />
          <button className="btn sm pri" disabled={!all} onClick={async () => { if (!confirm(`Move every agent to ${modelLabel(all)}?`)) return; const r = await post<{ changed: number }>("/api/agents/use-model", { model: all }); reloadAgents(); toast(`${r.changed} agents now use ${modelLabel(all)}`); }}>Apply</button>
          {!k?.anthropic && mode !== "mock" && <span className="hint">No Anthropic key: agents on Claude models won't run until you move them.</span>}
        </div>
        <table className="tbl"><thead><tr><th>Agent</th><th>Role</th><th>Model</th><th>Effort</th></tr></thead><tbody>
          {llm.map((a) => <tr key={a.id}><td><b>{a.name}</b></td><td className="ink2">{a.role}</td>
            <td><ModelPicker models={pickable} value={a.model} onChange={(v) => useFor(a.id, v)} inUse={inUse} /></td>
            <td>{(() => {
              const claude = a.model.startsWith("claude-"), meta = pickable.find((m) => m.id === a.model), none = !claude && meta?.reasoning === false;
              const levels = claude ? ["low", "medium", "high", "xhigh", "max"] : ["low", "medium", "high"];
              return <select className="in" style={{ padding: "4px 8px" }} value={none ? "" : claude || levels.includes(a.effort) ? a.effort : "high"} disabled={none}
                title={none ? "This model has no reasoning effort setting" : claude ? "How hard the model thinks before answering" : "Sent as reasoning_effort. Models that don't support it just ignore it."}
                onChange={async (e) => { await patch(`/api/agents/${a.id}`, { effort: e.target.value }); reloadAgents(); toast(`${a.name}: effort ${e.target.value}`); }}>
                {none && <option value="">n/a</option>}{levels.map((x) => <option key={x}>{x}</option>)}</select>;
            })()}</td></tr>)}</tbody></table>
      </div>

      <div className="card pad">
        <div className="sec-t">Available models <span className="r">{models?.length ?? 0} from your providers · ★ pins a model to the top of every picker</span></div>
        {!models?.length && <div className="hint">No models fetched yet. Add a provider; the list comes from its own models endpoint.</div>}
        {!!models?.length && <ModelBrowser models={pickable} agents={llm} onUse={useFor}
          providers={keys.filter((x) => x.kind !== "anthropic").map((x) => ({ id: x.id, label: x.label }))}
          onAddManual={async (provider, model) => { try { setModels(await post("/api/models/manual", { provider, model })); reload(); toast(`${model} added`); } catch (er) { toast((er as Error).message); } }} />}
        {!models?.length && keys.filter((x) => x.kind !== "anthropic" && !x.models).map((x) => <div key={x.id} className="pv-models"><b>{x.label}</b> <span className="muted">no models listed</span>
          <form className="row" style={{ gap: 6, marginTop: 8 }} onSubmit={async (e) => { e.preventDefault(); try { setModels(await post("/api/models/manual", { provider: x.id, model: manual[x.id] })); setManual({ ...manual, [x.id]: "" }); reload(); } catch (er) { toast((er as Error).message); } }}>
            <input className="in mono" style={{ maxWidth: 320, padding: "5px 10px", fontSize: "calc(12px * var(--fs, 1))" }} placeholder="Model id, e.g. llama3.1:8b" value={manual[x.id] ?? ""} onChange={(e) => setManual({ ...manual, [x.id]: e.target.value })} />
            <button className="btn sm" disabled={!manual[x.id]?.trim()}>Add</button></form></div>)}
      </div>
      <DisplaySettings />
    </div></div>
    {adding && <AddProvider preset={adding} onClose={() => setAdding(null)} onDone={(m) => { setAdding(null); toast(m); reload(); reloadModels(); }} />}
  </>;
}

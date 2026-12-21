"use client";
import { useMemo, useState } from "react";
import { modelLabel } from "@/components/ui";
import { Badges } from "@/components/ModelPicker";
import { applyFilter, bareId, CAP_LABEL, type Caps, emptyFilter, fmtCtx, fmtPrice, type ModelFilter, type ModelInfo, type Sort, usePins, useViews } from "@/lib/models";

const CAPS: Caps[] = ["pinned", "inuse", "free", "tools", "vision", "reasoning", "long"];
const PRICE_CAPS: [string, number | null][] = [["Any price", null], ["≤ $0.25 / 1M", 0.25], ["≤ $1 / 1M", 1], ["≤ $5 / 1M", 5], ["≤ $15 / 1M", 15]];
const PAGE = 50;
const when = (t?: number) => t ? new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short" }) : "—";

type Agent = { id: string; name: string; model: string };

/** Every model from your providers, searchable and filterable, with pins, saved views and one-click "use for an agent". */
export function ModelBrowser({ models, agents, onUse, providers, onAddManual }: {
  models: ModelInfo[]; agents: Agent[]; onUse: (agentId: string, model: string) => Promise<void>;
  providers: { id: string; label: string }[]; onAddManual: (provider: string, model: string) => Promise<void> }) {
  const [f, setF] = useState<ModelFilter>(emptyFilter);
  const [n, setN] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);
  const [manual, setManual] = useState({ provider: "", model: "" });
  const { pins, toggle } = usePins();
  const { views, add, remove } = useViews();
  const inUse = useMemo(() => new Set(agents.map((a) => a.model)), [agents]);
  const provs = useMemo(() => [...new Map(models.map((m) => [m.provider, m.providerLabel])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [models]);
  const owners = useMemo(() => { const c = new Map<string, number>(); for (const m of models) if (m.owner) c.set(m.owner, (c.get(m.owner) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1]); }, [models]);
  const rows = useMemo(() => applyFilter(models, f, { pinned: pins, inUse }), [models, f, pins, inUse]);
  const set = (x: Partial<ModelFilter>) => { setF({ ...f, ...x }); setN(PAGE); };
  const flip = (c: Caps) => set({ caps: f.caps.includes(c) ? f.caps.filter((y) => y !== c) : [...f.caps, c] });
  const sortBy = (s: Sort) => set({ sort: f.sort === s && s === "cheapest" ? "priciest" : s });
  const dirty = JSON.stringify(f) !== JSON.stringify(emptyFilter);
  const counts = useMemo(() => Object.fromEntries(CAPS.map((c) => [c, applyFilter(models, { ...emptyFilter, caps: [c] }, { pinned: pins, inUse }).length])), [models, pins, inUse]);
  const Th = ({ s, children, style }: { s?: Sort; children: React.ReactNode; style?: React.CSSProperties }) =>
    <th style={style} className={s ? "mb-th" : ""} onClick={s ? () => sortBy(s) : undefined}>{children}{s && (f.sort === s || (s === "cheapest" && f.sort === "priciest")) ? (f.sort === "priciest" ? " ↓" : " ↑") : ""}</th>;

  return <div className="mbr">
    <div className="mbr-bar">
      <div className="mp-search box">
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="m11 11 3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        <input placeholder={`Search ${models.length} models by name, id, provider or maker`} value={f.q} onChange={(e) => set({ q: e.target.value })} />
        {f.q && <button className="linkbtn" onClick={() => set({ q: "" })}>clear</button>}
      </div>
      <select className="mp-sel" value={f.provider} onChange={(e) => set({ provider: e.target.value })}>
        <option value="">All providers</option>{provs.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>
      {owners.length > 1 && <select className="mp-sel" value={f.owner} onChange={(e) => set({ owner: e.target.value })}>
        <option value="">All makers</option>{owners.map(([o, c]) => <option key={o} value={o}>{o} ({c})</option>)}</select>}
      <select className="mp-sel" value={String(f.maxPrice)} onChange={(e) => set({ maxPrice: e.target.value === "null" ? null : Number(e.target.value) })} title="Blended price: 3 parts input to 1 part output">
        {PRICE_CAPS.map(([l, v]) => <option key={l} value={String(v)}>{l}</option>)}</select>
      <select className="mp-sel" value={f.sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
        <option value="relevance">Best match</option><option value="cheapest">Cheapest first</option><option value="priciest">Priciest first</option>
        <option value="context">Longest context</option><option value="newest">Newest</option><option value="name">A–Z</option></select>
    </div>
    <div className="mp-filters" style={{ padding: "8px 0 0" }}>
      {CAPS.map((c) => <button key={c} className={`mp-chip ${f.caps.includes(c) ? "on" : ""}`} onClick={() => flip(c)} disabled={!counts[c] && !f.caps.includes(c)}>
        {CAP_LABEL[c]} <span className="muted">{counts[c]}</span></button>)}
      <span style={{ flex: 1 }} />
      {dirty && <button className="linkbtn" onClick={() => { setF(emptyFilter); setN(PAGE); }}>Reset</button>}
      {dirty && <button className="btn sm" onClick={() => { const name = prompt("Name this view", f.q || f.caps.map((c) => CAP_LABEL[c]).join(" + ") || "My view"); if (name?.trim()) add(name.trim(), f); }}>Save view</button>}
    </div>
    {!!views.length && <div className="mp-filters" style={{ padding: "6px 0 0" }}>
      <span className="hint">Saved views:</span>
      {views.map((v) => <span key={v.name} className={`mp-chip view ${JSON.stringify(v.filter) === JSON.stringify(f) ? "on" : ""}`}>
        <button onClick={() => { setF(v.filter); setN(PAGE); }}>{v.name}</button>
        <button className="x" title="Delete view" onClick={() => remove(v.name)}>×</button></span>)}
    </div>}

    <div className="hint" style={{ margin: "10px 0 6px" }}>{rows.length === models.length ? `${models.length} models` : `${rows.length} of ${models.length} models`}
      {models.some((m) => m.priceIn === undefined) && " · prices show where the provider reports them"}</div>
    <div className="mbr-table"><table className="tbl"><thead><tr>
      <th style={{ width: 28 }} /><Th s="name">Model</Th><th>Provider</th><Th s="context" style={{ textAlign: "right" }}>Context</Th>
      <Th s="cheapest" style={{ textAlign: "right" }}>Input / 1M</Th><th style={{ textAlign: "right" }}>Output / 1M</th><Th s="newest">Released</Th><th />
    </tr></thead><tbody>
      {rows.slice(0, n).map((m) => <tr key={m.id} className={open === m.id ? "mb-open" : ""}>
        <td><button className={`mp-star ${pins.has(m.id) ? "on" : ""}`} title={pins.has(m.id) ? "Unpin" : "Pin: pinned models come first in every model picker"} onClick={() => toggle(m.id)}>★</button></td>
        <td style={{ maxWidth: 380 }}>
          <div className="mp-name"><b>{m.displayName && m.displayName !== bareId(m.id) && !m.displayName.includes(":") ? m.displayName : modelLabel(m.id)}</b>
            {inUse.has(m.id) && <span className="mb inuse" title={agents.filter((a) => a.model === m.id).map((a) => a.name).join(", ")}>in use · {agents.filter((a) => a.model === m.id).length}</span>}<Badges m={m} /></div>
          <div className="mp-sub mono" title={m.description}>{bareId(m.id)}</div>
        </td>
        <td className="ink2">{m.providerLabel}</td>
        <td style={{ textAlign: "right" }}>{fmtCtx(m.maxInputTokens)}</td>
        <td style={{ textAlign: "right" }}>{fmtPrice(m.priceIn)}</td>
        <td style={{ textAlign: "right" }}>{fmtPrice(m.priceOut)}</td>
        <td className="ink2">{when(m.created)}</td>
        <td style={{ textAlign: "right", whiteSpace: "nowrap", position: "relative" }}>
          <button className="btn sm ghost" title="Copy model id" onClick={() => navigator.clipboard?.writeText(bareId(m.id))}>Copy id</button>
          <button className="btn sm" onClick={() => setOpen(open === m.id ? null : m.id)}>Use for…</button>
          {open === m.id && <div className="mb-menu" onMouseLeave={() => setOpen(null)}>
            {agents.map((a) => <button key={a.id} disabled={a.model === m.id} onClick={async () => { setOpen(null); await onUse(a.id, m.id); }}>
              {a.name}<span className="muted">{a.model === m.id ? "already" : modelLabel(a.model)}</span></button>)}
            <button className="all" onClick={async () => { setOpen(null); if (confirm(`Move every agent to ${modelLabel(m.id)}?`)) await onUse("*", m.id); }}>Every agent</button>
          </div>}
        </td>
      </tr>)}
      {!rows.length && <tr><td colSpan={8} className="mp-empty">No models match these filters. {dirty && <button className="linkbtn" onClick={() => setF(emptyFilter)}>Reset</button>}</td></tr>}
    </tbody></table></div>
    {rows.length > n && <div style={{ textAlign: "center", marginTop: 10 }}>
      <button className="btn sm" onClick={() => setN(n + PAGE * 2)}>Show {Math.min(PAGE * 2, rows.length - n)} more</button>
      <span className="hint" style={{ marginLeft: 10 }}>{rows.length - n} hidden</span></div>}

    {!!providers.length && <form className="row mbr-manual" onSubmit={async (e) => { e.preventDefault(); await onAddManual(manual.provider || providers[0].id, manual.model.trim()); setManual({ ...manual, model: "" }); }}>
      <span className="hint">Model not listed?</span>
      <select className="mp-sel" value={manual.provider || providers[0].id} onChange={(e) => setManual({ ...manual, provider: e.target.value })}>
        {providers.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
      <input className="in mono" style={{ maxWidth: 300, padding: "5px 10px", fontSize: "calc(12px * var(--fs, 1))" }} placeholder="Model id, e.g. llama3.1:8b" value={manual.model} onChange={(e) => setManual({ ...manual, model: e.target.value })} />
      <button className="btn sm" disabled={!manual.model.trim()}>Add</button>
    </form>}
  </div>;
}

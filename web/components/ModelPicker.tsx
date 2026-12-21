"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { modelLabel } from "@/components/ui";
import { applyFilter, bareId, CAP_LABEL, type Caps, emptyFilter, fmtCtx, fmtPrice, type ModelFilter, type ModelInfo, type Sort, usePins } from "@/lib/models";

const PICK_CAPS: Caps[] = ["pinned", "free", "tools", "vision", "reasoning", "long"];
const SHOW = 150;

export function Badges({ m }: { m: ModelInfo }) {
  return <span className="mp-badges">
    {(m.free || m.priceIn === 0) && <span className="mb free">free</span>}
    {m.tools && <span className="mb" title="Tool use">tools</span>}
    {m.vision && <span className="mb" title="Accepts images">images</span>}
    {m.reasoning && <span className="mb" title="Reasoning model">reasoning</span>}
    {m.tools === false && <span className="mb warn" title="This model can't call tools, so agents can only write text with it">no tools</span>}
  </span>;
}

/** A searchable model dropdown: type to search, filter by capability or provider, ↑↓ Enter to choose. */
export function ModelPicker({ models, value, onChange, inUse, placeholder = "Choose a model…", width = 300 }:
  { models: ModelInfo[]; value: string; onChange: (id: string) => void; inUse?: Set<string>; placeholder?: string; width?: number }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<ModelFilter>(emptyFilter);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean }>({ left: 0, top: 0, up: false });
  const btn = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const { pins, toggle } = usePins();
  const cur = models.find((m) => m.id === value);
  const providers = useMemo(() => [...new Map(models.map((m) => [m.provider, m.providerLabel])).entries()], [models]);
  const rows = useMemo(() => open ? applyFilter(models, f, { pinned: pins, inUse: inUse ?? new Set() }) : [], [open, models, f, pins, inUse]);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect(), W = 600, H = 470;
    const up = r.bottom + H > window.innerHeight - 8 && r.top > window.innerHeight - r.bottom;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - W - 8)), top: up ? r.top - 6 : r.bottom + 6, up });
    setTimeout(() => input.current?.focus({ preventScroll: true }), 0);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const close = () => setOpen(false);
    const scrolled = (e: Event) => { if (!pop.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away); window.addEventListener("resize", close); document.addEventListener("scroll", scrolled, true);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("resize", close); document.removeEventListener("scroll", scrolled, true); };
  }, [open]);
  useEffect(() => { setHi(0); list.current?.scrollTo({ top: 0 }); }, [f]);
  useEffect(() => { list.current?.querySelector<HTMLElement>(`[data-i="${hi}"]`)?.scrollIntoView({ block: "nearest" }); }, [hi]);

  const choose = (id: string) => { onChange(id); setOpen(false); setF(emptyFilter); };
  const flip = (c: Caps) => setF((x) => ({ ...x, caps: x.caps.includes(c) ? x.caps.filter((y) => y !== c) : [...x.caps, c] }));
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((h) => Math.min(h + 1, Math.min(rows.length, SHOW) - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); if (rows[hi]) choose(rows[hi].id); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); btn.current?.focus(); }
  };

  return <>
    <button ref={btn} type="button" className={`mp-btn ${open ? "on" : ""}`} style={{ width }} onClick={() => setOpen((o) => !o)} aria-haspopup="listbox" aria-expanded={open}>
      <span className="mp-cur">{value ? <><b>{modelLabel(value)}</b><span className="muted">{cur?.providerLabel ?? (value.startsWith("claude-") ? "Anthropic" : "")}</span></> : <span className="muted">{placeholder}</span>}</span>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
    </button>
    {open && createPortal(<div ref={pop} className="mp-pop" role="dialog" style={{ left: pos.left, top: pos.top, transform: pos.up ? "translateY(-100%)" : undefined }} onKeyDown={key}>
      <div className="mp-search">
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="m11 11 3.5 3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
        <input ref={input} placeholder={`Search ${models.length} models… try "gpt", "llama 70b", "coder"`} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        {f.q && <button className="linkbtn" onClick={() => setF({ ...f, q: "" })}>clear</button>}
      </div>
      <div className="mp-filters">
        {PICK_CAPS.map((c) => <button key={c} className={`mp-chip ${f.caps.includes(c) ? "on" : ""}`} onClick={() => flip(c)}>{CAP_LABEL[c]}</button>)}
        <span style={{ flex: 1 }} />
        {providers.length > 1 && <select className="mp-sel" value={f.provider} onChange={(e) => setF({ ...f, provider: e.target.value })}>
          <option value="">All providers</option>{providers.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select>}
        <select className="mp-sel" value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value as Sort })}>
          <option value="relevance">Best match</option><option value="cheapest">Cheapest</option><option value="context">Longest context</option>
          <option value="newest">Newest</option><option value="name">A–Z</option></select>
      </div>
      <div className="mp-list" ref={list} role="listbox">
        {!rows.length && <div className="mp-empty">No models match. {f.caps.length || f.provider ? <button className="linkbtn" onClick={() => setF({ ...emptyFilter, q: f.q })}>Clear filters</button> : null}</div>}
        {rows.slice(0, SHOW).map((m, i) => <div key={m.id} data-i={i} role="option" aria-selected={m.id === value}
          className={`mp-row ${i === hi ? "hi" : ""} ${m.id === value ? "sel" : ""}`} onMouseMove={() => setHi(i)} onClick={() => choose(m.id)}>
          <button className={`mp-star ${pins.has(m.id) ? "on" : ""}`} title={pins.has(m.id) ? "Unpin" : "Pin to the top"} onClick={(e) => { e.stopPropagation(); toggle(m.id); }}>★</button>
          <div className="mp-main">
            <div className="mp-name"><b>{m.displayName && m.displayName !== bareId(m.id) && !m.displayName.includes(":") ? m.displayName : modelLabel(m.id)}</b>
              {inUse?.has(m.id) && <span className="mb inuse">in use</span>}<Badges m={m} /></div>
            <div className="mp-sub mono">{bareId(m.id)}</div>
          </div>
          <div className="mp-meta"><span>{m.providerLabel}</span><span>{fmtCtx(m.maxInputTokens)} ctx</span>
            <span title="per million tokens, input / output">{m.priceIn === undefined ? "price —" : `${fmtPrice(m.priceIn)} / ${fmtPrice(m.priceOut)}`}</span></div>
        </div>)}
        {rows.length > SHOW && <div className="mp-empty">{rows.length - SHOW} more. Keep typing to narrow it down.</div>}
      </div>
      <div className="mp-foot"><span>{rows.length} of {models.length}</span><span>↑↓ move · Enter choose · Esc close · ★ pins a model to the top</span></div>
    </div>, document.body)}
  </>;
}

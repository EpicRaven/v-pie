"use client";
import { useEffect, useMemo, useState } from "react";
import { ACCS, BGS, CLOTHES, EYES, FACIAL, HAIR, HAIR_COLORS, makePack, MOUTHS, PACKS, Portrait, SKINS, TOPS,
  randomTraits, rng, type Gender, type Pack, type Traits } from "@/lib/pfp";

const LABEL: Record<string, string> = {
  dot: "Dot", smile: "Smile", calm: "Calm", wide: "Bright", neutral: "Neutral", grin: "Grin",
  none: "None", stubble: "Stubble", beard: "Beard", mustache: "Mustache",
  glasses: "Glasses", round: "Round frames", shades: "Shades", headphones: "Headphones", earrings: "Earrings", beanie: "Beanie",
  crew: "Crew neck", collar: "Collar", hoodie: "Hoodie",
};

function Chips<T extends string>({ value, options, onChange, label = (x: T) => LABEL[x] ?? x }: { value: T; options: readonly T[]; onChange: (v: T) => void; label?: (x: T) => string }) {
  return <div className="pe-chips">{options.map((o) => <button key={o} type="button" className={`mp-chip ${o === value ? "on" : ""}`} onClick={() => onChange(o)}>{label(o)}</button>)}</div>;
}
function Swatches({ value, colors, onChange }: { value: string | number; colors: string[]; onChange: (i: number, c: string) => void }) {
  return <div className="pe-sw">{colors.map((c, i) => <button key={c} type="button" title={c} aria-label={c}
    className={value === i || value === c ? "on" : ""} style={{ background: c }} onClick={() => onChange(i, c)} />)}</div>;
}

/** Pick a portrait from a generated pack, then fine-tune any trait. */
export function PortraitEditor({ name, value, color, onSave, onReset, saving }: {
  name: string; value: Traits; color?: string; onSave: (t: Traits) => void; onReset?: () => void; saving?: boolean }) {
  const [t, setT] = useState<Traits>(value);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9));
  const [keepColor, setKeepColor] = useState(!!color);
  useEffect(() => setT(value), [value]);
  const set = (x: Partial<Traits>) => setT((cur) => ({ ...cur, ...x }));
  const pack = useMemo(() => makePack(seed, t.gender, t.pack, 12).map((p) => (keepColor && color ? { ...p, clothes: color } : p)), [seed, t.gender, t.pack, keepColor, color]);
  const switchGender = (g: Gender) => {
    if (g === t.gender) return;
    const r = rng(seed + (g === "male" ? 1 : 2));
    const fresh = randomTraits(r, g, t.pack, t.clothes);
    set({ gender: g, hair: fresh.hair, facial: g === "male" ? t.facial : "none", acc: ACCS[g].includes(t.acc) ? t.acc : "none" });
  };
  const dirty = JSON.stringify(t) !== JSON.stringify(value);
  const initial = name.charAt(0).toUpperCase();

  return <div className="pe">
    <div className="pe-left">
      <div className="pe-big"><Portrait traits={t} initial={initial} title={name} /></div>
      <div className="pe-sizes">{[56, 32, 22].map((s) => <div key={s} className="pe-mini" style={{ width: s, height: s }}><Portrait traits={t} initial={initial} /></div>)}</div>
      <div className="col" style={{ gap: 6, width: "100%" }}>
        <button className="btn pri" disabled={!dirty || saving} onClick={() => onSave(t)}>{saving ? "Saving…" : dirty ? "Save portrait" : "Saved"}</button>
        <button className="btn" onClick={() => setT({ ...randomTraits(rng(Math.random() * 1e9), t.gender, t.pack), clothes: keepColor && color ? color : t.clothes })}>Surprise me</button>
        {onReset && <button className="btn ghost" onClick={onReset}>Reset to default</button>}
      </div>
    </div>
    <div className="pe-right">
      <div className="pe-row"><span className="pe-lb">Style pack</span>
        <div className="pe-packs">{PACKS.map((p) => <button key={p.id} type="button" className={`pe-pack ${t.pack === p.id ? "on" : ""}`} onClick={() => set({ pack: p.id as Pack })}>
          <span className="pe-pack-av"><Portrait traits={{ ...t, pack: p.id as Pack }} initial={initial} /></span><b>{p.name}</b><small>{p.note}</small></button>)}</div></div>
      <div className="pe-row"><span className="pe-lb">Version</span>
        <div className="seg"><button className={t.gender === "female" ? "on" : ""} onClick={() => switchGender("female")}>Female</button>
          <button className={t.gender === "male" ? "on" : ""} onClick={() => switchGender("male")}>Male</button></div></div>

      <div className="pe-row"><span className="pe-lb">Pack · {t.gender === "female" ? "female" : "male"} · {PACKS.find((p) => p.id === t.pack)?.name}</span>
        <div className="row" style={{ gap: 8 }}>
          {color && <label className="hint row" style={{ gap: 5 }}><input type="checkbox" checked={keepColor} onChange={(e) => setKeepColor(e.target.checked)} /> keep {name}'s colour</label>}
          <button className="btn sm" onClick={() => setSeed(Math.floor(Math.random() * 1e9))}>New pack ↻</button></div></div>
      <div className="pe-grid">{pack.map((p, i) => <button key={`${seed}-${i}`} type="button" className="pe-cell" title="Use this one" onClick={() => setT(p)}
        style={{ animationDelay: `${i * 25}ms` }}><Portrait traits={p} initial={initial} /></button>)}</div>

      {t.pack !== "monogram" && <details className="pe-tune" open>
        <summary>Fine-tune</summary>
        <div className="pe-row"><span className="pe-lb">Skin</span><Swatches value={t.skin} colors={SKINS} onChange={(i) => set({ skin: i })} /></div>
        <div className="pe-row"><span className="pe-lb">Hair</span><Chips value={t.hair} options={HAIR[t.gender].map((h) => h.id)} label={(x) => HAIR[t.gender].find((h) => h.id === x)?.name ?? x} onChange={(v) => set({ hair: v })} /></div>
        <div className="pe-row"><span className="pe-lb">Hair colour</span><Swatches value={t.hairColor} colors={HAIR_COLORS} onChange={(i) => set({ hairColor: i })} /></div>
        <div className="pe-row"><span className="pe-lb">Eyes</span><Chips value={t.eyes} options={EYES} onChange={(v) => set({ eyes: v })} /></div>
        <div className="pe-row"><span className="pe-lb">Mouth</span><Chips value={t.mouth} options={MOUTHS} onChange={(v) => set({ mouth: v })} /></div>
        {t.gender === "male" && <div className="pe-row"><span className="pe-lb">Facial hair</span><Chips value={t.facial} options={FACIAL} onChange={(v) => set({ facial: v })} /></div>}
        <div className="pe-row"><span className="pe-lb">Accessory</span><Chips value={t.acc} options={ACCS[t.gender]} onChange={(v) => set({ acc: v })} /></div>
        <div className="pe-row"><span className="pe-lb">Top</span><Chips value={t.top} options={TOPS} onChange={(v) => set({ top: v })} /></div>
        <div className="pe-row"><span className="pe-lb">Clothes</span><Swatches value={t.clothes} colors={color && !CLOTHES.includes(color) ? [color, ...CLOTHES] : CLOTHES} onChange={(_, c) => set({ clothes: c })} /></div>
        <div className="pe-row"><span className="pe-lb">Background</span><Swatches value={t.bg} colors={BGS} onChange={(i) => set({ bg: i })} /></div>
      </details>}
      {t.pack === "monogram" && <div className="pe-row"><span className="pe-lb">Tile colour</span><Swatches value={t.clothes} colors={color && !CLOTHES.includes(color) ? [color, ...CLOTHES] : CLOTHES} onChange={(_, c) => set({ clothes: c })} /></div>}
    </div>
  </div>;
}

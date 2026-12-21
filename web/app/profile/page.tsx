"use client";
import { useEffect, useMemo, useState } from "react";
import { DisplaySettings } from "@/components/DisplaySettings";
import { PortraitEditor } from "@/components/PortraitEditor";
import { colorOf, Icon, Top, useTraits } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { defaultTraits, Portrait, type Traits } from "@/lib/pfp";
import { feeling, MOODS, SIGNATURES } from "@/lib/mood";
import { useStore, type Persona } from "@/lib/store";
import { ACCENTS, DARK_ACC, FX, isDark, MODES, normalizeTheme, PRESETS, TARGETS, type Accent, type Theme } from "@/lib/theme";

type Tab = "profile" | "portraits" | "themes";

export default function ProfilePage() {
  const [tab, setTab] = useState<Tab>("profile");
  useEffect(() => {
    const read = () => { const h = window.location.hash.slice(1) as Tab; if (h === "portraits" || h === "themes" || h === "profile") setTab(h); };
    read(); addEventListener("hashchange", read); return () => removeEventListener("hashchange", read);
  }, []);
  const go = (t: Tab) => { setTab(t); history.replaceState(null, "", `#${t}`); };
  return <>
    <Top title="Profile & appearance" sub="How you and your agents look and talk, and how the app looks. Only an agent's personality reaches its prompt (one short line)." />
    <div className="tabs" style={{ padding: "0 24px" }}>
      <button className={tab === "profile" ? "on" : ""} onClick={() => go("profile")}>Your profile</button>
      <button className={tab === "portraits" ? "on" : ""} onClick={() => go("portraits")}>Agent portraits</button>
      <button className={tab === "themes" ? "on" : ""} onClick={() => go("themes")}>Display & themes</button>
    </div>
    <div className="page">
      {tab === "profile" && <ProfileTab />}
      {tab === "portraits" && <PortraitsTab />}
      {tab === "themes" && <ThemesTab />}
    </div>
  </>;
}

function useSavePortrait() {
  const { reloadLook, toast } = useStore();
  const [saving, setSaving] = useState(false);
  const save = async (id: string, traits: Traits, name: string) => {
    setSaving(true);
    try { await put(`/api/avatars/${encodeURIComponent(id)}`, { traits }); reloadLook(); toast(`Saved ${name}'s portrait`); }
    catch (e) { toast((e as Error).message); } finally { setSaving(false); }
  };
  const reset = async (id: string, name: string) => {
    await del(`/api/avatars/${encodeURIComponent(id)}`).catch(() => {}); reloadLook(); toast(`${name} is back to the default portrait`);
  };
  return { saving, save, reset };
}

function ProfileTab() {
  const { look, reloadLook, toast } = useStore();
  const traitsOf = useTraits();
  const [name, setName] = useState(look.profile.name);
  const [title, setTitle] = useState(look.profile.title);
  useEffect(() => { setName(look.profile.name); setTitle(look.profile.title); }, [look.profile]);
  const dirty = name.trim() !== look.profile.name || title.trim() !== look.profile.title;
  const saveProfile = async () => {
    try { await put("/api/appearance/profile", { name, title }); reloadLook(); toast("Profile saved"); } catch (e) { toast((e as Error).message); }
  };
  const p = useSavePortrait();
  const mine = traitsOf("you") ?? defaultTraits("you", "#4F46E5");

  return <div className="col" style={{ gap: 16, maxWidth: 980 }}>
    <div className="card pad">
      <h3 style={{ margin: "0 0 12px" }}>About you</h3>
      <div className="row" style={{ gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div className="field" style={{ flex: "1 1 220px", margin: 0 }}><label className="lb">Name</label>
          <input className="in" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="You" /></div>
        <div className="field" style={{ flex: "1 1 260px", margin: 0 }}><label className="lb">Title</label>
          <input className="in" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="Owner" /></div>
        <button className="btn pri" disabled={!dirty || !name.trim()} onClick={saveProfile}>{dirty ? "Save" : "Saved"}</button>
      </div>
      <div className="hint" style={{ marginTop: 8 }}>Shown on the sidebar card and next to your messages in the feed.</div>
    </div>
    <div className="card pad">
      <h3 style={{ margin: "0 0 4px" }}>Your portrait</h3>
      <div className="hint" style={{ marginBottom: 14 }}>Pick one from a generated pack, then fine-tune it.</div>
      <PortraitEditor name={look.profile.name || "You"} value={mine} saving={p.saving}
        onSave={(t) => p.save("you", t, "your")} onReset={look.avatars.you ? () => p.reset("you", "You") : undefined} />
    </div>
  </div>;
}

function PortraitsTab() {
  const { agents, look } = useStore();
  const traitsOf = useTraits();
  const [sel, setSel] = useState<string>("");
  const [q, setQ] = useState("");
  const list = useMemo(() => agents.filter((a) => !q || `${a.name} ${a.role}`.toLowerCase().includes(q.toLowerCase())), [agents, q]);
  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get("agent");
    if (!sel && agents.length) setSel(want && agents.some((a) => a.id === want) ? want : agents[0].id);
  }, [agents, sel]);
  const a = agents.find((x) => x.id === sel);
  const p = useSavePortrait();
  const value = a ? traitsOf(a.id) ?? defaultTraits(a.id, colorOf(a.id)) : null;

  return <div className="pp">
    <div className="card pp-list">
      <input className="in" placeholder="Find an agent…" value={q} onChange={(e) => setQ(e.target.value)} style={{ margin: 10, width: "calc(100% - 20px)" }} />
      {list.map((x) => { const t = traitsOf(x.id); return <button key={x.id} className={`pp-row ${sel === x.id ? "on" : ""}`} onClick={() => setSel(x.id)}>
        <span className="pp-av">{t && <Portrait traits={t} initial={x.name[0]} />}</span>
        <span style={{ minWidth: 0, textAlign: "left" }}><b>{x.name}</b><small>{x.role}</small></span>
        {look.avatars[x.id] ? <span className="pp-mark" title="Custom portrait">●</span> : null}
      </button>; })}
    </div>
    <div className="card pad" style={{ minWidth: 0 }}>
      {a && value ? <>
        <h3 style={{ margin: "0 0 4px" }}>{a.name}'s portrait</h3>
        <div className="hint" style={{ marginBottom: 14 }}>Four style packs, each in female and male versions. Generate a pack, pick one, fine-tune.</div>
        <PortraitEditor key={a.id} name={a.name} value={value} color={colorOf(a.id)} saving={p.saving}
          onSave={(t) => p.save(a.id, t, a.name)} onReset={look.avatars[a.id] ? () => p.reset(a.id, a.name) : undefined} />
        {a.kind === "llm" && <PersonaEditor key={`p-${a.id}`} id={a.id} name={a.name} />}
      </> : <div className="muted">No agents yet.</div>}
    </div>
  </div>;
}

function PersonaEditor({ id, name }: { id: string; name: string }) {
  const { look, reloadLook, toast } = useStore();
  const cur = look.personas[id];
  const [p, setP] = useState<Persona>(cur ?? { mood: "neutral", emoji: "some" });
  const [custom, setCustom] = useState("");
  useEffect(() => { if (cur) setP(cur); }, [cur]);
  const dirty = JSON.stringify(p) !== JSON.stringify(cur ?? null);
  const save = async () => {
    try { await put(`/api/personas/${id}`, p); reloadLook(); toast(`${name} now feels ${MOODS.find((m) => m.id === p.mood)?.name.toLowerCase()}`); } catch (e) { toast((e as Error).message); }
  };
  const reset = async () => { await del(`/api/personas/${id}`).catch(() => {}); setP({ mood: "neutral", emoji: "some" }); reloadLook(); toast(`${name}'s personality reset`); };
  const sample = feeling("done", p) ?? "";
  return <div className="persona">
    <div className="row" style={{ justifyContent: "space-between", marginBottom: 4 }}>
      <h3 style={{ margin: 0 }}>Personality & emojis</h3>
      <div className="row" style={{ gap: 6 }}>{cur && <button className="btn sm ghost" onClick={reset}>Reset</button>}
        <button className="btn sm pri" disabled={!dirty} onClick={save}>{dirty ? "Save personality" : "Saved"}</button></div>
    </div>
    <div className="hint" style={{ marginBottom: 12 }}>How {name} talks in the feed and which emojis it uses. Adds one short line to its prompt; code and files stay emoji-free.</div>
    <div className="pe-row" style={{ marginBottom: 12 }}><span className="pe-lb">Mood</span>
      <div className="mood-grid">{MOODS.map((m) => <button key={m.id} className={`mood-opt ${p.mood === m.id ? "on" : ""}`} onClick={() => setP({ ...p, mood: m.id })}>
        <span className="mood-em">{m.emoji}</span><b>{m.name}</b><small>{m.note}</small></button>)}</div></div>
    <div className="row" style={{ gap: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
      <div className="pe-row"><span className="pe-lb">Emojis in posts</span>
        <div className="seg">{([["off", "None"], ["some", "A few"], ["lots", "Lots"]] as const).map(([v, t]) => <button key={v} className={p.emoji === v ? "on" : ""} onClick={() => setP({ ...p, emoji: v })}>{t}</button>)}</div></div>
      <div className="pe-row" style={{ flex: 1, minWidth: 260 }}><span className="pe-lb">Signature emoji · used when it finishes something, and to react when you tag it</span>
        <div className="sig-row">{SIGNATURES.map((e) => <button key={e} className={p.signature === e ? "on" : ""} disabled={p.emoji === "off"} onClick={() => setP({ ...p, signature: p.signature === e ? undefined : e })}>{e}</button>)}
          <input className="in sig-in" placeholder="or type one" maxLength={8} value={custom} disabled={p.emoji === "off"}
            onChange={(e) => setCustom(e.target.value)} onBlur={() => { if (custom.trim()) { setP({ ...p, signature: custom.trim() }); setCustom(""); } }} /></div></div>
    </div>
    {p.emoji !== "off" && <div className="persona-prev"><span className="mood-bubble static">{feeling("working", p)}</span> working
      <span className="mood-bubble static">{sample}</span> done <span className="mood-bubble static">{feeling("failed", p)}</span> stuck <span className="mood-bubble static">🙋</span> needs you</div>}
  </div>;
}

function ThemeSwatch({ t, big }: { t: Theme; big?: boolean }) {
  const a = ACCENTS[t.accent], dark = isDark(t.mode), acc = dark ? DARK_ACC[t.accent] : a.acc;
  const style = { "--acc": acc, "--fx-strength": t.strength, "--fx-speed": t.speed === "slow" ? 1.7 : t.speed === "fast" ? .55 : 1 } as React.CSSProperties;
  return <div className={`fxsw th-sw ${dark ? "sw-dark" : "sw-light"} ${big ? "big" : ""}`} data-fx={t.fx} style={style}>
    <div className="th-rail" /><div className="th-body"><i style={{ background: acc }} /><i /><i className="short" /></div>
  </div>;
}

function ThemesTab() {
  const { look, reloadLook, previewTheme, toast } = useStore();
  const [t, setT] = useState<Theme>(look.theme);
  const [name, setName] = useState("");
  useEffect(() => setT(look.theme), [look.theme]);
  useEffect(() => { previewTheme(t); }, [t, previewTheme]);
  useEffect(() => () => previewTheme(null), [previewTheme]);
  const set = (x: Partial<Theme>) => setT((c) => ({ ...c, ...x, name: x.name ?? undefined }));
  const same = (x: Theme, y: Theme) => JSON.stringify({ ...x, name: 0 }) === JSON.stringify({ ...y, name: 0 });
  const dirty = !same(t, look.theme);

  const apply = async (theme = t) => {
    try { await put("/api/appearance/theme", { theme }); reloadLook(); toast(`Theme ${theme.name ? `"${theme.name}" ` : ""}applied`); }
    catch (e) { toast((e as Error).message); }
  };
  const saveAs = async () => {
    const n = name.trim(); if (!n) return;
    try { await post("/api/appearance/themes", { theme: { ...t, name: n } }); await put("/api/appearance/theme", { theme: { ...t, name: n } });
      reloadLook(); setName(""); toast(`Saved "${n}" to your themes`); }
    catch (e) { toast((e as Error).message); }
  };
  const remove = async (n: string) => {
    if (!confirm(`Delete the theme "${n}"?`)) return;
    await del(`/api/appearance/themes/${encodeURIComponent(n)}`).catch(() => {}); reloadLook(); toast(`Deleted "${n}"`);
  };
  // A light preset keeps whichever mode you chose; the dark presets bring their own.
  const pick = (th: Theme) => normalizeTheme({ ...th, mode: th.mode ?? t.mode });
  const Card = ({ th, mine }: { th: Theme; mine?: boolean }) => <div className={`th-card ${same(pick(th), t) ? "on" : ""}`}>
    <button className="th-pick" onClick={() => setT(pick(th))}><ThemeSwatch t={pick(th)} />
      {th.mode === "dark" && <span className="th-mode">DARK</span>}
      <b>{th.name}</b><small>{ACCENTS[th.accent].name} · {FX.find((f) => f.id === th.fx)?.name}</small></button>
    {mine && <button className="th-del" title="Delete theme" aria-label={`Delete ${th.name}`} onClick={() => remove(th.name!)}><Icon name="trash" size={13} /></button>}
  </div>;

  return <div className="col" style={{ gap: 16 }}>
    <DisplaySettings />
    <div className="card pad">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div><h3 style={{ margin: 0 }}>Themes</h3><div className="hint">Click one to preview it on the whole app. Nothing changes for good until you apply it.</div></div>
        <div className="row" style={{ gap: 8 }}>
          {dirty && <button className="btn" onClick={() => setT(look.theme)}>Undo preview</button>}
          <button className="btn pri" disabled={!dirty} onClick={() => apply()}>{dirty ? "Apply theme" : "Applied"}</button></div>
      </div>
      <div className="pe-row" style={{ marginBottom: 14 }}><span className="pe-lb">Appearance</span>
        <div className="mode-pick" role="radiogroup" aria-label="Appearance">{MODES.map((m) => <button key={m.id} role="radio" aria-checked={t.mode === m.id}
          className={`mode-opt ${t.mode === m.id ? "on" : ""}`} onClick={() => set({ mode: m.id })}>
          <span className={`mode-sw ${m.id[0]}`}><i /></span>{m.name}</button>)}</div></div>
      <div className="th-grid">{PRESETS.map((th) => <Card key={th.name} th={th} />)}</div>
      {look.themes.length > 0 && <>
        <div className="pe-lb" style={{ margin: "16px 0 8px" }}>Your themes</div>
        <div className="th-grid">{look.themes.map((th) => <Card key={th.name} th={th} mine />)}</div>
      </>}
    </div>

    <div className="card pad">
      <h3 style={{ margin: "0 0 4px" }}>Make your own</h3>
      <div className="hint" style={{ marginBottom: 14 }}>Choose an accent, an animated background and which parts of the app get it. Save as many as you like.</div>
      <div className="th-make">
        <div className="col" style={{ gap: 14, minWidth: 0 }}>
          <div className="pe-row"><span className="pe-lb">Accent</span>
            <div className="pe-sw">{(Object.keys(ACCENTS) as Accent[]).map((k) => <button key={k} title={ACCENTS[k].name} aria-label={ACCENTS[k].name}
              className={t.accent === k ? "on" : ""} style={{ background: ACCENTS[k].acc }} onClick={() => set({ accent: k })} />)}</div></div>
          <div className="pe-row"><span className="pe-lb">Background animation</span>
            <div className="th-fx">{FX.map((f) => <button key={f.id} className={`th-fxb ${t.fx === f.id ? "on" : ""}`} onClick={() => set({ fx: f.id, targets: f.id !== "none" && !t.targets.length ? ["page"] : t.targets })}>
              <ThemeSwatch t={{ ...t, fx: f.id }} /><b>{f.name}</b><small>{f.note}</small></button>)}</div></div>
          <div className="pe-row"><span className="pe-lb">Put it behind</span>
            <div className="pe-chips">{TARGETS.map((g) => { const on = t.targets.includes(g.id); return <button key={g.id} className={`mp-chip ${on ? "on" : ""}`} disabled={t.fx === "none"}
              onClick={() => set({ targets: on ? t.targets.filter((x) => x !== g.id) : [...t.targets, g.id] })}>{on ? "✓ " : ""}{g.name}</button>; })}</div></div>
          <div className="row" style={{ gap: 24, flexWrap: "wrap" }}>
            <div className="pe-row"><span className="pe-lb">Speed</span>
              <div className="seg">{(["slow", "normal", "fast"] as const).map((s) => <button key={s} className={t.speed === s ? "on" : ""} onClick={() => set({ speed: s })}>{s[0].toUpperCase() + s.slice(1)}</button>)}</div></div>
            <div className="pe-row" style={{ flex: 1, minWidth: 200 }}><span className="pe-lb">Strength · {Math.round(t.strength * 100)}%</span>
              <input type="range" min={15} max={100} value={Math.round(t.strength * 100)} onChange={(e) => set({ strength: Number(e.target.value) / 100 })} /></div>
          </div>
        </div>
        <div className="col" style={{ gap: 10 }}>
          <ThemeSwatch t={t} big />
          <input className="in" placeholder="Name this theme…" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && saveAs()} />
          <button className="btn pri" disabled={!name.trim()} onClick={saveAs}>Save & apply</button>
          <div className="hint">Motion stops automatically if your system asks for reduced motion.</div>
        </div>
      </div>
    </div>
  </div>;
}

"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { colorOf, modelLabel, Rich, Top, usd } from "@/components/ui";
import { api, patch, post, type Agent, type Model } from "@/lib/api";
import { useStore } from "@/lib/store";

const TASKS = ["Copy & content", "Release notes", "SEO meta", "Emails", "Docs", "UI components", "API endpoints", "Data models", "Tests", "Code review", "Research", "Migrations"];
const TOOLS: [string, string, string][] = [["files.read", "fs.read", "Read files in the squad workspace"], ["files.write", "fs.write", "Write files (Governance may ask first)"],
  ["shell", "shell", "Run commands through Hook"], ["memory", "memory", "Read and propose memory"], ["connections", "ask Plug", "Ask Plug to connect MCP tools"],
  ["ask", "ask you", "Tag you with questions"], ["review", "review", "Leave review comments"], ["skills", "skills", "Load attached skills"], ["remote", "remote", "Run commands on your machines over SSH"]];
const AUTONOMY: [Agent["autonomy"] & string, string][] = [["strict", "Ask every step"], ["default", "Ask for risky actions"], ["auto", "Full auto"]];
const STEPS = ["Identity", "Skills & tools", "Model & guardrails"];

type Form = { name: string; role: string; prompt: string; tasks: string[]; tools: string[]; skills: string[]; model: string; effort: string; autonomy: string; budgetTaskUsd: number; dailyBudgetUsd: number };
const blank: Form = { name: "", role: "", prompt: "", tasks: [], tools: ["files.read", "files.write", "memory", "ask", "skills"], skills: [], model: "claude-sonnet-5-5", effort: "medium", autonomy: "default", budgetTaskUsd: 1, dailyBudgetUsd: 5 };

export default function CreateAgent() {
  const router = useRouter();
  const { reloadAgents, toast, squad } = useStore();
  const [editId, setEditId] = useState<string | null>(null);
  const [orig, setOrig] = useState<Agent | null>(null);
  const [f, setF] = useState<Form>(blank);
  const [step, setStep] = useState(0);
  const [models, setModels] = useState<{ id: string; group: string }[]>(["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"].map((id) => ({ id, group: "Anthropic" })));
  const [skills, setSkills] = useState<{ id: string; name: string; description: string }[]>([]);
  const [custom, setCustom] = useState("");
  const [err, setErr] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const flip = (k: "tasks" | "tools" | "skills", v: string) => setF((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");
    api<(Model & { providerLabel?: string })[]>("/api/models").then((m) => m.length && setModels(m.map((x) => ({ id: x.id, group: x.providerLabel ?? "Anthropic" })))).catch(() => {});
    api<any[]>("/api/skills").then(setSkills).catch(() => {});
    if (id) api<Agent[]>("/api/agents").then((all) => {
      const a = all.find((x) => x.id === id); if (!a) return;
      setEditId(id); setOrig(a); setStep(0);
      setF({ name: a.name, role: a.role, prompt: a.prompt, tasks: a.tasks ?? [], tools: a.tools?.length ? a.tools : TOOLS.map((t) => t[0]), skills: a.skills ?? [],
        model: a.model, effort: a.effort, autonomy: a.autonomy ?? "default", budgetTaskUsd: a.budgetTaskUsd, dailyBudgetUsd: a.dailyBudgetUsd ?? 5 });
    });
  }, []);

  const handle = (editId ?? f.name).toLowerCase().replace(/[^a-z0-9-]/g, "");
  const promptTokens = Math.round((f.prompt.length + 2400) / 4); // role block + shared tool list
  const ok = [!!(f.name && f.role && f.prompt.length >= 20), true, true];
  const behaviourChanged = orig && (orig.prompt !== f.prompt || orig.model !== f.model || orig.effort !== f.effort || orig.autonomy !== f.autonomy || orig.role !== f.role
    || JSON.stringify(orig.tasks ?? []) !== JSON.stringify(f.tasks) || JSON.stringify(orig.tools ?? []) !== JSON.stringify(f.tools) || JSON.stringify(orig.skills ?? []) !== JSON.stringify(f.skills));
  const sample = useMemo(() => {
    const t = f.tasks[0]?.toLowerCase() ?? "first pass";
    return `My ${t} is ready in \`${f.tasks[0] ? t.replace(/[^a-z]+/g, "-") : "work"}.md\`. @Atlas it's ready for review. @You OK to ship?`;
  }, [f.tasks]);

  const save = async () => {
    setErr("");
    try {
      const body = { ...f, name: f.name.trim(), role: f.role.trim() };
      const a = editId ? await patch<Agent>(`/api/agents/${editId}`, body) : await post<Agent>("/api/agents", body);
      reloadAgents(); toast(editId ? `${a.name} saved as v${a.version ?? 1}` : `${a.name} joined the squad`); router.push("/agents/");
    } catch (e) { setErr((e as Error).message); }
  };

  return <>
    <Top title={editId ? `Edit ${orig?.name ?? "agent"}` : "Create an agent"} sub={`Step ${step + 1} of 3 · ${STEPS[step]}`}>
      <Link className="btn" href="/agents/">Cancel</Link>
      {step > 0 && <button className="btn" onClick={() => setStep(step - 1)}>← Back</button>}
      {step < 2 ? <button className="btn pri" disabled={!ok[step]} onClick={() => setStep(step + 1)}>Continue →</button>
        : <button className="btn pri" disabled={!ok[0]} onClick={save}>{editId ? "Save changes" : "Create agent"}</button>}
    </Top>
    <div className="page"><div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 380px", gap: 20, maxWidth: 1180, alignItems: "start" }}>
      <div className="card" style={{ padding: "20px 22px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6, marginBottom: 20 }}>
          {STEPS.map((s, i) => <button key={s} onClick={() => (i === 0 || ok[0]) && setStep(i)} style={{ textAlign: "left" }}>
            <div style={{ height: 4, borderRadius: 99, background: i <= step ? "var(--acc)" : "var(--line2)" }} />
            <div style={{ fontSize: 11.5, fontWeight: 600, marginTop: 6, color: i === step ? "var(--ink)" : "var(--ink3)" }}>{i + 1}. {s}</div></button>)}
        </div>
        {step === 0 && <>
          <div className="grid2" style={{ gap: 14 }}>
            <div className="field"><label className="lb">Name & handle</label>
              <div style={{ position: "relative" }}><input className="in" value={f.name} disabled={!!editId && orig?.builtin} onChange={(e) => set("name", e.target.value)} placeholder="Muse" />
                {handle && <span className="muted" style={{ position: "absolute", right: 11, top: 8, fontSize: 13 }}>@{handle}</span>}</div></div>
            <div className="field"><label className="lb">Role</label><input className="in" value={f.role} onChange={(e) => set("role", e.target.value)} placeholder="Brand & Copywriter" /></div>
          </div>
          <div className="field"><label className="lb">What is this agent for? <span className="muted">(plain English, becomes its cached system prompt)</span></label>
            <textarea className="ta" rows={6} value={f.prompt} onChange={(e) => set("prompt", e.target.value)}
              placeholder="Writes landing page copy, microcopy and release notes in our brand voice. Reads #memory/brand.md before writing. Tags @Pixel when copy is ready to drop in, and asks @You before publishing anything public." />
            <div className="hint" style={{ marginTop: 6 }}>Use @Name to say who it hands work to, #memory/… for files it should read first. At least 20 characters.</div></div>
          <div className="field"><label className="lb">Tasks it can claim <span className="muted">· Atlas routes matching subtasks to it</span></label>
            <div className="picks">{[...new Set([...TASKS, ...f.tasks])].map((t) => <button key={t} className={`pick ${f.tasks.includes(t) ? "on" : ""}`} onClick={() => flip("tasks", t)}>{t}</button>)}
              <form onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { flip("tasks", custom.trim()); setCustom(""); } }}>
                <input className="in" style={{ width: 130, padding: "5px 10px" }} placeholder="+ custom" value={custom} onChange={(e) => setCustom(e.target.value)} /></form></div></div>
        </>}
        {step === 1 && <>
          <div className="field"><label className="lb">Tools <span className="muted">· shell calls are routed through @Hook; Governance rules still apply</span></label>
            <div className="picks">{TOOLS.map(([k, l, d]) => <button key={k} title={d} className={`pick ${f.tools.includes(k) ? "on" : ""}`} onClick={() => flip("tools", k)}>{l}</button>)}
              <Link className="pick add" href="/connections/">+ ask Plug to find a tool</Link></div></div>
          <div className="field"><label className="lb">Skills <span className="muted">· loaded on demand, so unused skills cost nothing</span></label>
            {skills.length ? <div className="col" style={{ gap: 6 }}>{skills.map((s) => <label key={s.id} className="row" style={{ border: "1px solid var(--line)", borderRadius: 8, padding: "8px 11px", cursor: "pointer", alignItems: "flex-start" }}>
              <input type="checkbox" checked={f.skills.includes(s.id)} onChange={() => flip("skills", s.id)} style={{ marginTop: 3 }} />
              <div style={{ minWidth: 0 }}><b style={{ fontSize: 13 }}>{s.name}</b> <span className="muted mono" style={{ fontSize: 11 }}>{s.id.split("/").slice(0, 2).join("/")}</span>
                <div className="hint">{s.description?.slice(0, 160)}</div></div></label>)}</div>
              : <div className="hint">No skills installed yet. <Link className="tag" href="/skills/">Browse 16k+ skills →</Link></div>}
            {!!skills.length && <Link className="tag" style={{ fontSize: 12.5, display: "inline-block", marginTop: 8 }} href="/skills/">Browse more skills →</Link>}</div>
        </>}
        {step === 2 && <>
          <div className="grid2" style={{ gap: 18 }}>
            <div className="field"><label className="lb">Model routing</label>
              {models.length <= 8 && new Set(models.map((m) => m.group)).size === 1
                ? <div className="picks">{models.map((m) => <button key={m.id} className={`pick ${f.model === m.id ? "on" : ""}`} onClick={() => set("model", m.id)}>{modelLabel(m.id)}</button>)}</div>
                : <select className="in" value={f.model} onChange={(e) => set("model", e.target.value)}>
                  {!models.some((m) => m.id === f.model) && <option value={f.model}>{modelLabel(f.model)}</option>}
                  {[...new Set(models.map((m) => m.group))].map((g) => <optgroup key={g} label={g}>{models.filter((m) => m.group === g).map((m) => <option key={m.id} value={m.id}>{modelLabel(m.id)}</option>)}</optgroup>)}</select>}
              <label className="lb" style={{ marginTop: 12 }}>Effort</label>
              <div className="picks">{["low", "medium", "high"].map((e) => <button key={e} disabled={!f.model.startsWith("claude-")} className={`pick ${f.effort === e ? "on" : ""}`} onClick={() => set("effort", e)}>{e}</button>)}</div></div>
            <div className="field"><label className="lb">Budget</label>
              <div className="row"><span className="muted" style={{ width: 70, fontSize: 12.5 }}>Per task $</span><input className="in" type="number" min={0.05} step={0.05} value={f.budgetTaskUsd} onChange={(e) => set("budgetTaskUsd", Number(e.target.value))} /></div>
              <div className="row" style={{ marginTop: 8 }}><span className="muted" style={{ width: 70, fontSize: 12.5 }}>Per day $</span><input className="in" type="number" min={0} step={1} value={f.dailyBudgetUsd} onChange={(e) => set("dailyBudgetUsd", Number(e.target.value))} /></div>
              <div className="hint" style={{ marginTop: 6 }}>Ledger pauses it and tags you when it hits a cap.</div></div>
            <div className="field"><label className="lb">Autonomy</label>
              <div className="picks">{AUTONOMY.map(([k, l]) => <button key={k} className={`pick ${f.autonomy === k ? "on" : ""}`} onClick={() => set("autonomy", k)}>{l}</button>)}</div>
              <div className="hint" style={{ marginTop: 6 }}>{f.autonomy === "strict" ? "Every write and command goes to your Inbox." : f.autonomy === "auto" ? "Runs anything Governance allows, including unknown commands. Hard blocks still apply." : "Follows your Governance rules: safe actions run, risky ones ask."}</div></div>
            <div className="field"><label className="lb">Version</label>
              <div className="in" style={{ background: "#FAFAFA" }}>{editId ? `v${orig?.version ?? 1} live${behaviourChanged ? ` · saving creates v${(orig?.version ?? 1) + 1}` : " · no behaviour changes yet"}` : "v1 · changes create v2 · roll back anytime"}</div></div>
          </div>
        </>}
        {err && <div className="err-box" style={{ marginTop: 10 }}>{err}</div>}
      </div>

      <div className="col">
        <div className="sec-t muted" style={{ fontSize: 11.5, letterSpacing: .6, marginBottom: 0 }}>LIVE PREVIEW</div>
        <div className="card profile" style={{ overflow: "hidden" }}><div className="cover" />
          <div style={{ padding: "0 16px 16px", marginTop: -36 }}>
            <div className="av lg" style={{ background: f.name ? colorOf(handle) : "#A1A1AA", width: 64, height: 64, fontSize: 24 }}>{(f.name || "?").charAt(0).toUpperCase()}</div>
            <div className="row" style={{ marginTop: 8 }}><b style={{ fontSize: 18 }}>{f.name || "New agent"}</b>{f.role && <span className="chip">{f.role}</span>}</div>
            <div className="muted" style={{ fontSize: 12.5 }}>@{handle || "handle"} · joins {squad?.title ?? "your squads"}</div>
            <div className="picks" style={{ marginTop: 10 }}><span className="chip">{modelLabel(f.model)}</span><span className="chip">{f.tools.length} tools</span>
              {!!f.skills.length && <span className="chip c-acc">{f.skills.length} skills</span>}<span className="chip">{usd(f.budgetTaskUsd)}/task</span></div>
          </div></div>
        <div className="sec-t muted" style={{ fontSize: 11.5, letterSpacing: .6, marginBottom: 0 }}>HOW IT WILL POST</div>
        <div className="card pad"><div className="row" style={{ alignItems: "flex-start" }}>
          <div className="av sm" style={{ background: f.name ? colorOf(handle) : "#A1A1AA" }}>{(f.name || "?").charAt(0).toUpperCase()}</div>
          <div style={{ fontSize: 13, lineHeight: 1.55 }}><b>{f.name || "New agent"}</b> <span className="muted" style={{ fontSize: 11.5 }}>· preview</span><div><Rich text={sample} /></div></div></div></div>
        <div className="card pad" style={{ background: "#FAFAFA" }}><b style={{ fontSize: 13 }}>Cost note from Ledger</b>
          <div className="ink2" style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.5 }}>{f.name || "This agent"}'s prompt is about {(promptTokens / 1000).toFixed(1)}k tokens and shared by every turn, so it will be cached. Expect roughly 70% cheaper input after the first call.
            {f.model.includes("opus") && " Opus costs about 2× Sonnet; Atlas already plans on Opus, so most builders don't need it."}</div></div>
      </div>
    </div></div>
  </>;
}

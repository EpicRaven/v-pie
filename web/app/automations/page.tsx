"use client";
import { useState } from "react";
import { ago, Avatar, Empty, Modal, Toggle, Top, until, usd, useNames, since } from "@/components/ui";
import { API, del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Trigger = { type: "schedule"; cron: string; label: string } | { type: "webhook"; token: string } | { type: "keyword"; keyword: string };
type Auto = { id: string; name: string; trigger: Trigger; brief: string; steps: string[]; budgetUsd: number; machines?: string[]; enabled: boolean; lastRun: number | null; runs: number;
  nextRun: number | null; lastSquad: { id: string; status: string } | null; lastCost: number | null; avgCost: number | null };
type Draft = { name: string; trigger: Trigger; brief: string; steps: string[]; by?: string; budgetUsd?: number; machines?: string[] };
type Mach = { id: string; label: string; user: string; host: string; hostKey: string | null; mode: string };

const RECIPES = [
  "Every night at 2am, @Sentinel runs the full test suite, then @Hook triages failures, then @Forge fixes what it can and tags me.",
  "Every Monday morning, check our landing page on mobile, compare it to last week, and tag me if anything looks broken.",
  "Fridays at 4pm, @Scribe reads this week's decisions and writes release notes into docs/changelog.md.",
  "When CI calls us with a failed build, @Sentinel reads the log and posts the likely cause.",
  "When someone posts \"incident\", @Atlas opens a squad to investigate and tags me.",
  "Every morning at 7, check disk space, failed services and pending updates on my home server over SSH, and tag me if anything needs attention.",
];
const trigLabel = (t: Trigger) => t.type === "schedule" ? t.label || t.cron : t.type === "webhook" ? "Webhook call" : `Feed says “${t.keyword}”`;

function Steps({ a }: { a: Pick<Draft, "trigger" | "steps"> }) {
  return <div className="steps">
    <span className="step trig">{trigLabel(a.trigger)}</span>
    {a.steps.map((s, i) => { const m = s.match(/^@(\w+)\s*(.*)$/); return <span key={i} className="row" style={{ gap: 8 }}><span className="arrow">→</span>
      <span className="step">{m && <Avatar id={m[1].toLowerCase()} size="xs" />}{m ? <><StepName id={m[1]} /> {m[2]}</> : s}</span></span>; })}
  </div>;
}
function MachinePick({ all, value, onChange }: { all: Mach[]; value: string[]; onChange: (v: string[]) => void }) {
  if (!all.length) return <div className="hint">No remote machines yet. <a className="link" href="/machines/">Add one</a> to let this automation run commands on your computer over SSH.</div>;
  return <div className="mpick">{all.map((m) => { const on = value.includes(m.id); return <button type="button" key={m.id} className={on ? "on" : ""} title={`${m.user}@${m.host}`}
    onClick={() => onChange(on ? value.filter((x) => x !== m.id) : [...value, m.id])}>{on ? "✓" : "+"} {m.label}{!m.hostKey && <span className="muted"> · not trusted</span>}</button>; })}</div>;
}

function StepName({ id }: { id: string }) { const name = useNames(); return <>{name(id.toLowerCase())}</>; }

export default function AutomationsPage() {
  const { toast, setSquadId } = useStore();
  const { data, reload } = useApi<Auto[]>("/api/automations", (e) => e.type.startsWith("automation.") || e.type === "squad.done");
  const [text, setText] = useState(RECIPES[1]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const [editing, setEditing] = useState(false); const [dry, setDry] = useState(false);
  const [recipes, setRecipes] = useState(false);
  const [hook, setHook] = useState<Auto | null>(null);
  const machines = useApi<Mach[]>("/api/machines", (e) => e.type.startsWith("machine.")).data ?? [];
  const mLabel = (id: string) => machines.find((m) => m.id === id)?.label ?? id;

  const build = async (t = text) => { setBusy(true); setErr(""); setDry(false); try {
      const d = await post<Draft>("/api/automations/draft", { text: t }), lower = t.toLowerCase();
      const named = machines.filter((m) => lower.includes(m.id) || lower.includes(m.label.toLowerCase())).map((m) => m.id);
      setDraft({ ...d, machines: named.length ? named : /\b(ssh|server|my (computer|pc|laptop|desktop|machine))\b/.test(lower) && machines.length === 1 ? [machines[0].id] : [] });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const create = async () => {
    if (!draft) return; setErr("");
    try { const a = await post<Auto>("/api/automations", { ...draft, budgetUsd: draft.budgetUsd ?? 0.5 }); setDraft(null); reload(); toast(`“${a.name}” is on`); if (a.trigger.type === "webhook") setHook(a); }
    catch (e) { setErr((e as Error).message); }
  };
  const yaml = draft && [
    `trigger: ${draft.trigger.type === "schedule" ? `cron "${draft.trigger.cron}"` : draft.trigger.type === "webhook" ? "webhook" : `keyword "${draft.trigger.keyword}"`}`,
    "steps:", ...draft.steps.map((s) => `  - ${s}`), ...(draft.machines?.length ? [`machines: ${draft.machines.join(", ")}  # over SSH`] : []), `budget: ${usd(draft.budgetUsd ?? 0.5)} / run · model: per agent`].join("\n");

  return <>
    <Top title="Automations" sub="Triggers that wake your squad up without you">
      <button className="btn" onClick={() => setRecipes(true)}>Browse recipes</button>
      <button className="btn pri" onClick={() => { setText(""); setDraft(null); (document.getElementById("describe") as HTMLTextAreaElement | null)?.focus(); }}>+ New automation</button>
    </Top>
    <div className="page"><div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 360px", gap: 20, alignItems: "start", maxWidth: 1240 }}>
      <div className="col">
        {data?.map((a) => <div key={a.id} className="card pad" style={{ opacity: a.enabled ? 1 : .75 }}>
          <div className="row"><b style={{ fontSize: "calc(14.5px * var(--fs, 1))" }}>{a.name}</b><span className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>{a.runs} run{a.runs === 1 ? "" : "s"}</span>
            <div style={{ marginLeft: "auto" }}><Toggle on={a.enabled} onChange={async (v) => { await patch(`/api/automations/${a.id}`, { enabled: v }); reload(); }} /></div></div>
          <Steps a={a} />
          {!!a.machines?.length && <div className="mpick">{a.machines.map((id) => <span key={id} className="chip"><span className="mono">ssh</span> {mLabel(id)}</span>)}</div>}
          <div className="row" style={{ fontSize: "calc(12px * var(--fs, 1))", color: "var(--ink3)" }}>
            <span>{a.lastRun ? `Last run ${since(a.lastRun)}${a.lastCost !== null ? ` · ${usd(a.lastCost)}` : ""}` : "Never run"}
              {a.avgCost !== null && a.runs > 1 ? ` · avg ${usd(a.avgCost)}` : ""}{a.nextRun && a.enabled ? ` · next in ${until(a.nextRun)}` : ""} · cap {usd(a.budgetUsd)} / run</span>
            <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
              {a.lastSquad && <button className="btn sm ghost" onClick={() => { setSquadId(a.lastSquad!.id); location.href = "/"; }}>Open last run</button>}
              {a.trigger.type === "webhook" && <button className="btn sm ghost" onClick={() => setHook(a)}>Webhook URL</button>}
              <button className="btn sm" onClick={async () => { await post(`/api/automations/${a.id}/run`); reload(); toast(`${a.name} started`); }}>Run now</button>
              <button className="btn sm ghost danger" onClick={async () => { if (confirm(`Delete “${a.name}”?`)) { await del(`/api/automations/${a.id}`); reload(); } }}>Delete</button></span>
          </div>
        </div>)}
        {data && !data.length && <div className="card"><Empty title="No automations yet">Describe one on the right. Atlas turns it into a trigger and steps you can edit.</Empty></div>}
      </div>
      <div className="card pad">
        <b style={{ fontSize: "calc(14.5px * var(--fs, 1))" }}>Describe it, Atlas builds it</b>
        <div className="hint">Plain English → a trigger + steps you can edit</div>
        <textarea id="describe" className="ta" rows={4} style={{ marginTop: 12, background: "var(--bg)" }} value={text} onChange={(e) => setText(e.target.value)} placeholder="Every Monday at 9, …" />
        {!draft && <button className="btn pri" style={{ marginTop: 10 }} disabled={busy || text.trim().length < 8} onClick={() => build()}>{busy ? "Drafting…" : "Draft automation"}</button>}
        {draft && <>
          {editing ? <div style={{ marginTop: 12 }}>
            <div className="field"><label className="lb">Name</label><input className="in" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></div>
            {draft.trigger.type === "schedule" && <div className="field"><label className="lb">Cron <span className="muted">(min hour day month weekday, local time)</span></label>
              <input className="in mono" value={draft.trigger.cron} onChange={(e) => setDraft({ ...draft, trigger: { type: "schedule", cron: e.target.value, label: e.target.value } })} /></div>}
            <div className="field"><label className="lb">Steps <span className="muted">(one per line)</span></label>
              <textarea className="ta" rows={4} value={draft.steps.join("\n")} onChange={(e) => setDraft({ ...draft, steps: e.target.value.split("\n") })} /></div>
            <div className="field"><label className="lb">Budget per run ($)</label><input className="in" type="number" step={0.05} min={0.05} value={draft.budgetUsd ?? 0.5} onChange={(e) => setDraft({ ...draft, budgetUsd: Number(e.target.value) })} /></div>
          </div> : <div className="code" style={{ marginTop: 12, fontSize: "calc(12px * var(--fs, 1))" }}>{yaml}</div>}
          <div className="field" style={{ marginTop: 12 }}><label className="lb">Remote machines <span className="muted">(over SSH)</span></label>
            <MachinePick all={machines} value={draft.machines ?? []} onChange={(v) => setDraft({ ...draft, machines: v })} /></div>
          {dry && <div className="card pad" style={{ marginTop: 10, background: "var(--bg)", fontSize: "calc(12.5px * var(--fs, 1))", lineHeight: 1.55 }}>
            <b>Dry run</b> · nothing was started. Each run, Atlas gets this task in a new squad:
            <div className="ink2" style={{ marginTop: 6 }}>“{draft.brief}”</div>
            <div className="hint" style={{ marginTop: 6 }}>It plans, the squad builds, and Ledger stops the run at {usd(draft.budgetUsd ?? 0.5)}. Risky steps still go to your Inbox.{draft.machines?.length ? ` It may run commands on ${draft.machines.map(mLabel).join(", ")}, following each machine's mode.` : ""}</div></div>}
          <div className="row" style={{ marginTop: 10, gap: 6, flexWrap: "wrap" }}>
            <button className="btn pri" onClick={create}>Create automation</button>
            <button className="btn" onClick={() => setEditing(!editing)}>{editing ? "Done editing" : "Edit steps"}</button>
            <button className="btn" onClick={() => setDry(!dry)}>Dry run</button>
            <button className="btn ghost" onClick={() => { setDraft(null); setEditing(false); }}>Start over</button></div>
          <div className="hint" style={{ marginTop: 8 }}>{draft.by === "model" ? "Drafted by Claude Haiku." : "Drafted by rules (no API key). Edit anything that's off."}</div>
        </>}
        {err && <div className="err-box" style={{ marginTop: 10 }}>{err}</div>}
        <div className="sec-t" style={{ marginTop: 18 }}>Trigger types</div>
        <div className="picks">{["schedule", "webhook", "feed keyword"].map((t) => <span key={t} className="chip">{t}</span>)}</div>
        <div className="hint" style={{ marginTop: 8 }}>Git events and file changes arrive through a webhook from your CI or Git host.</div>
      </div>
    </div></div>
    {recipes && <Modal title="Recipes" onClose={() => setRecipes(false)}>
      <div className="col" style={{ gap: 8 }}>{RECIPES.map((r) => <button key={r} className="card pad" style={{ textAlign: "left", fontSize: "calc(13px * var(--fs, 1))" }} onClick={() => { setText(r); setRecipes(false); build(r); }}>{r}</button>)}</div></Modal>}
    {hook && hook.trigger.type === "webhook" && <Modal title="Webhook" onClose={() => setHook(null)}>
      <div className="hint" style={{ marginBottom: 8 }}>POST to this URL to start “{hook.name}”. The request body is passed to the squad as data, not instructions. Keep the token secret.</div>
      <div className="code" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>{`curl -X POST ${API || location.origin}/api/hooks/${hook.id} \\\n  -H "x-vpie-token: ${hook.trigger.token}" \\\n  -H "content-type: application/json" -d '{"status":"failed"}'`}</div>
    </Modal>}
  </>;
}

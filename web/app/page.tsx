"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Graph, useHandoffs, useLanes } from "@/components/Graph";
import { InboxActions } from "@/components/InboxActions";
import { ago, Avatar, Bar, Empty, Icon, Rich, StatusChip, Top, usd, useNames } from "@/components/ui";
import { post, previewUrl, type InboxItem, type Task, type VEvent } from "@/lib/api";
import { useSquad, useTick } from "@/lib/live";
import { useStore } from "@/lib/store";
import { REACTIONS } from "@/lib/mood";
import { PauseButton, StopButton, useHalt } from "@/components/StopButton";
import { AgentControls } from "@/components/AgentControls";
import { useComposer } from "@/lib/compose";
import { useTypeAnywhere } from "@/lib/drafts";
import { ApproveAll } from "@/components/ApproveAll";
import { Fold, Md } from "@/components/Md";

const IMG = /\.(svg|png|jpe?g|gif|webp)$/i;
const EXAMPLES = [
  "Build a landing page for a coffee subscription, a Stripe checkout API, and write the docs",
  "Add a dark-mode toggle to the settings page and test it",
  "Write a CLI that converts CSV to JSON, with tests and a README",
];

export default function FeedPage() {
  useTick(10_000);
  const { squadId, setSquadId, squad: meta, agentMap, deleteSquad, openAgent } = useStore();
  const { events, tasks, squad, cost } = useSquad(squadId);
  const lanes = useLanes(tasks, events);
  const handoffs = useHandoffs(events);
  const [q, setQ] = useState("");
  const name = useNames();

  const inbox = useMemo(() => {
    const m = new Map<string, InboxItem>();
    for (const e of events) {
      if (e.type === "inbox.created") m.set(e.data.item.id, e.data.item);
      if (e.type === "inbox.resolved" && m.has(e.data.id)) m.set(e.data.id, { ...m.get(e.data.id)!, status: e.data.decision, response: e.data.response });
    }
    return m;
  }, [events]);

  const root = tasks.find((t) => !t.parentId);
  const subs = tasks.filter((t) => t.parentId);
  const active = lanes.filter((l) => l.state === "working" || l.state === "waiting" || l.state === "paused").map((l) => l.id);
  const status = !squad ? null : squad.status === "stopped" ? "stopped" : squad.paused ? "paused" : squad.status === "done" ? "done" : subs.some((t) => t.status === "blocked") ? "needs you" : "building";
  const elapsed = squad ? Date.now() - squad.created_at : 0;
  const p = root?.progress ?? 0;
  const eta = squad?.status !== "done" && p > 4 ? Math.round((elapsed * (100 - p)) / p / 60000) : null;
  const shared = events.filter((e) => e.type === "resource.shared").slice(-5).reverse();

  const items = useMemo(() => buildFeed(events, tasks, inbox), [events, tasks, inbox]);
  const waiting = [...inbox.values()].filter((i) => i.kind === "approval" && i.status === "pending");
  const halted = useHalt(squad?.status);
  const shown = q ? items.filter((it) => it.text.toLowerCase().includes(q.toLowerCase())) : items;

  return <>
    <Top title={squad?.title ?? "Squad Feed"} chips={squad && <>
      <span className="chip c-acc">{lanes.filter((l) => agentMap[l.id]).length} agents</span>
      <span className="chip c-out"><span className={`live-dot ${status === "building" ? "" : "idle"}`} style={{ width: 6, height: 6, marginRight: 3 }} />{status}</span>
    </>}>
      <input className="search" placeholder="Search posts, agents, files…" value={q} onChange={(e) => setQ(e.target.value)} />
      {active.length > 0 && <div className="stack">{active.slice(0, 5).map((a) => <Avatar key={a} id={a} size="sm" live />)}</div>}
      <PauseButton squad={squad} busy={active.length} />
      <StopButton squad={squad} busy={active.length} />
      {squad && <button className="btn sm ghost danger icon-btn" title={squad.status === "done" ? "Delete this task" : "Stop and delete this task"} onClick={() => deleteSquad(squad)}>
        <Icon name="trash" size={14} /> Delete</button>}
    </Top>
    <div className={`feedwrap ${halted ? "halting" : ""} ${squad?.status === "stopped" ? "is-stopped" : ""}`}>
      <section className="feed">
        <Composer squadId={squadId} running={!!squad && squad.status !== "done" && squad.status !== "stopped"} stopped={squad?.status === "stopped"} onNew={(id) => setSquadId(id)} />
        {squadId && <ApproveAll squadId={squadId} count={waiting.length} high={waiting.filter((i) => i.risk === "high").length} />}
        {!squadId && <div className="card pad"><Empty title="Drop a task to start a squad">
          <div style={{ margin: "6px 0 14px" }}>Atlas breaks it down, the squad claims the pieces and you watch it build here.</div>
          <div className="col" style={{ gap: 8, alignItems: "center" }}>{EXAMPLES.map((x) => <ExampleButton key={x} text={x} onNew={setSquadId} />)}</div>
        </Empty></div>}
        {!q && squad && <Launch events={events} lanes={lanes} done={squad.status === "done" || squad.status === "stopped"} />}
        {!q && <WorkingNow lanes={lanes} name={name} squadId={squadId} />}
        {shown.map((it) => <div key={it.key} className="rise">{it.node}</div>)}
        {squadId && !items.length && <div className="card pad"><Empty title="Loading the squad…" /></div>}
      </section>
      <aside className="side">
        <h3><span className={`live-dot ${status === "building" ? "" : "idle"}`} />Live build
          <span className="muted" style={{ fontWeight: 600, fontSize: "calc(12px * var(--fs, 1))", marginLeft: "auto" }}>{Math.round(p)}%{squad?.status === "stopped" ? " · stopped" : eta !== null ? ` · ETA ${eta < 1 ? "<1" : eta} min` : squad?.status === "done" ? " · finished" : ""}</span></h3>
        <Bar value={p} tone={squad?.status === "done" ? "green" : ""} />
        {squadId ? <Graph lanes={lanes} handoffs={handoffs} /> : <div className="graph" style={{ height: 200, display: "grid", placeItems: "center" }}><span className="muted">The squad appears here when you drop a task</span></div>}
        <div className="row" style={{ justifyContent: "space-between" }}>
          <b style={{ fontSize: "calc(13.5px * var(--fs, 1))" }}>Lanes</b>
          {squadId && <Link href="/build/" className="btn sm ghost">Open Live Build <Icon name="arrow" size={13} /></Link>}
        </div>
        {lanes.filter((l) => l.id !== "atlas" && (l.tasks.length || l.state !== "idle")).map((l) => <div key={l.id} className={`lane clickable ${l.state}`} role="button" tabIndex={0} onClick={() => openAgent(l.id)} title="Activity and options">
          <Avatar id={l.id} size="sm" live={l.state === "working"} wait={l.state === "waiting"} />
          <div className="info"><b>{name(l.id)}{l.state === "working" && <Dots />}</b><div>{l.activity || "—"}</div></div>
          <div style={{ width: 90 }} className={l.state === "working" ? "bar-run" : ""}><Bar value={l.progress} tone={l.state === "waiting" ? "coral" : l.state === "done" ? "green" : ""} /></div>
          <div className="pct">{Math.round(l.progress)}%</div>
        </div>)}
        {!lanes.some((l) => l.tasks.length) && <div className="hint">No lanes yet.</div>}
        <b style={{ fontSize: "calc(13.5px * var(--fs, 1))", marginTop: 4 }}>Shared resources</b>
        {shared.length ? shared.map((e) => <a key={e.id} className="res" href={previewUrl(e.squadId, e.data.path)} target="_blank" rel="noreferrer">
          <Avatar id={e.actor} size="xs" /><Icon name="arrow" size={12} />{(e.data.to ?? []).length ? (e.data.to as string[]).map((t) => <Avatar key={t} id={t} size="xs" />) : <span>all</span>}
          <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><b>{name(e.actor)}</b> shared <span className="mono">{e.data.path}</span></span>
          <span className="t">{ago(e.ts)}</span></a>) : <div className="hint">Files agents share with each other show up here.</div>}
        {squad && <div className="hint">Spent on this squad: <b className="ink2">{usd(cost)}</b>{meta?.origin?.startsWith("automation") ? " · started by an automation" : ""}</div>}
      </aside>
    </div>
  </>;
}

/** The first moments of a squad: received → Atlas planning → specialists at work. Hands over to WorkingNow. */
function Launch({ events, lanes, done }: { events: VEvent[]; lanes: ReturnType<typeof useLanes>; done: boolean }) {
  const planned = events.some((e) => e.type === "plan.created");
  const working = lanes.some((l) => l.id !== "atlas" && (l.state === "working" || l.state === "done"));
  if (done || working) return null;
  const stage = planned ? 2 : 1;
  const steps = ["Task received", "Atlas is planning the work", "Handing pieces to the squad"];
  return <div className="card launch" role="status">
    <div className="launch-orb"><Avatar id="atlas" live /><i /><i /><i /></div>
    <div style={{ flex: 1, minWidth: 0 }}>
      <b>{planned ? "Plan ready · starting the squad" : "Got it · Atlas is reading your task"}<Dots /></b>
      <ol className="launch-steps">{steps.map((st, i) => <li key={st} className={i < stage ? "done" : i === stage ? "now" : ""}>
        <span className="ls-dot">{i < stage ? "✓" : ""}</span>{st}</li>)}</ol>
    </div>
  </div>;
}

/** Stop, shown in the feed: each agent powers down in turn. */
function StoppedCard({ e }: { e: VEvent }) {
  const name = useNames();
  const agents: string[] = (e.data.agents ?? []).filter((a: string) => a !== "you");
  return <div className="card stopped-card">
    <div className="stop-orb"><span className="stop-sq" /><i /><i /></div>
    <div style={{ flex: 1, minWidth: 0 }}>
      <b>You stopped the squad</b>
      <div className="hint">{e.data.tasks ? `${e.data.tasks} unfinished task${e.data.tasks > 1 ? "s" : ""} stopped` : "Nothing was mid-task"}{e.data.dropped ? ` · ${e.data.dropped} queued job${e.data.dropped > 1 ? "s" : ""} dropped` : ""} · files and feed kept · {ago(e.ts)}</div>
      {agents.length > 0 && <div className="pd-row">{agents.map((a, i) => <span key={a} className="pd-av" style={{ animationDelay: `${200 + i * 140}ms` }} title={`${name(a)} stopped`}><Avatar id={a} size="sm" /></span>)}</div>}
    </div>
  </div>;
}

const Dots = () => <span className="dots" aria-label="working"><i /><i /><i /></span>;

/** Who is busy right now, pinned above the feed while the squad runs. */
function WorkingNow({ lanes, name, squadId }: { lanes: ReturnType<typeof useLanes>; name: (id: string) => string; squadId?: string | null }) {
  const { openAgent } = useStore();
  const busy = lanes.filter((l) => l.state === "working" || l.state === "waiting" || l.state === "paused");
  if (!busy.length) return null;
  return <div className="card working-now">
    {busy.slice(0, 4).map((l) => <div key={l.id} className={`wn-row clickable ${l.state}`} onClick={() => openAgent(l.id)}>
      <Avatar id={l.id} size="sm" live={l.state === "working"} wait={l.state === "waiting"} />
      <div className="wn-txt"><b>{name(l.id)}</b> <span>{l.state === "waiting" ? "is waiting on you" : l.state === "paused" ? "is paused" : "is working"}</span>{l.state === "working" && <Dots />}
        <div className="wn-act">{l.activity || "thinking…"}</div></div>
      <AgentControls squadId={squadId} lane={l} name={name(l.id)} />
    </div>)}
    {busy.length > 4 && <div className="hint">+{busy.length - 4} more</div>}
  </div>;
}

function ExampleButton({ text, onNew }: { text: string; onNew: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  return <button className="btn" disabled={busy} style={{ whiteSpace: "normal", maxWidth: 520 }}
    onClick={async () => { setBusy(true); const r = await post("/api/tasks", { text }); onNew(r.squadId); }}>{text}</button>;
}

function Composer({ squadId, running, stopped, onNew }: { squadId: string | null; running: boolean; stopped?: boolean; onNew: (id: string) => void }) {
  const [mode, setMode] = useState<"post" | "task">("post");
  const [sent, setSent] = useState<"" | "task" | "post">("");
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const { toast } = useStore();
  const asTask = !squadId || mode === "task";
  const { text, setText, staged, unstage, upload, submit: send, busy, err } = useComposer(squadId, asTask, (id) => { onNew(id); setMode("post"); }, toast);
  useTypeAnywhere(box, squadId ?? "new");
  // Grow with the text (wrapped lines included) up to ~12 lines, then scroll.
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    el.style.height = "auto";
    const max = 300, h = Math.max(28, el.scrollHeight);
    el.style.height = `${Math.min(h, max)}px`; el.style.overflowY = h > max ? "auto" : "hidden";
  }, [text]);
  const submit = async () => { const r = await send(); if (r) { setSent(r); setTimeout(() => setSent(""), 1600); } box.current?.focus(); };
  const [drag, setDrag] = useState(false);
  return <div className={`card composer ${sent ? "sent" : ""} ${drag ? "drag" : ""}`}
    onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)}
    onDrop={(e) => { const fs = [...e.dataTransfer.files]; if (fs.length) { e.preventDefault(); upload(fs); } setDrag(false); }}>
    {sent && <div className="sent-badge" role="status"><span className="sent-check">✓</span>{sent === "task" ? "Task dropped · Atlas is on it" : "Posted to the squad"}</div>}
    <Avatar id="you" size="sm" />
    <div style={{ flex: 1 }}>
      <textarea ref={box} rows={1} data-no-draft value={text} onChange={(e) => setText(e.target.value)}
        onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); upload(fs); } }}
        placeholder={asTask ? "Drop a task for the squad… describe what to build" : "Message the squad… Atlas answers · @Forge, @Pixel or @all for everyone · or attach a file"}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} />
      {asTask && staged.length > 0 && <div className="att">{staged.map((f) => <span key={f.name} className="att-chip"><Icon name="file" size={12} />{f.name}
        <button aria-label={`Remove ${f.name}`} onClick={() => unstage(f)}>×</button></span>)}</div>}
      {err && <div className="err-box" style={{ marginTop: 6 }}>{err}</div>}
      {squadId && <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
        <div className="seg"><button className={mode === "post" ? "on" : ""} onClick={() => setMode("post")}>Message this squad</button>
          <button className={mode === "task" ? "on" : ""} onClick={() => setMode("task")}>New task</button></div>
        {!running && mode === "post" && <span className="hint" style={{ flex: "1 1 220px", minWidth: 0 }}>{stopped ? "You stopped this squad. Any message wakes it up: Atlas answers, or the agent you tag." : "This squad finished. Keep talking: Atlas answers, or the agent you tag."}</span>}
      </div>}
    </div>
    <div className="acts2">
      <input ref={file} type="file" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) upload(fs); e.target.value = ""; }} />
      <button className="btn sm" title={asTask ? "Attach files to this task" : "Share a file or image with the squad"} onClick={() => file.current?.click()}><Icon name="attach" size={13} />Attach</button>
      <button className="btn sm pri" disabled={busy || !text.trim()} onClick={submit}>{asTask ? "Drop task ↵" : "Post ↵"}</button>
    </div>
  </div>;
}

// ---------------------------------------------------------------------------
type Item = { key: string; text: string; node: ReactNode; ran?: InboxItem[] };

function buildFeed(events: VEvent[], tasks: Task[], inbox: Map<string, InboxItem>): Item[] {
  const out: Item[] = [];
  let sys: VEvent[] = [];
  const rx = new Map<number, Rx>();
  for (const e of events) if (e.type === "reaction") { const l = rx.get(e.data.to) ?? []; l.push({ emoji: e.data.emoji, by: e.actor }); rx.set(e.data.to, l); }
  const flush = () => { if (sys.length) { const g = sys; out.push({ key: `sys-${g[0].id}`, text: g.map(sysText).join(" "), node: <SysGroup events={g} /> }); sys = []; } };
  for (const e of events) {
    const d = e.data;
    if (e.type === "post" || e.type === "agent.note") {
      // Plug's tag is shown with its connect card below.
      if (e.actor === "plug" && [...inbox.values()].some((i) => i.kind === "connection" && Math.abs(i.ts - e.ts) < 3000)) continue;
      // Scout's note is shown with its suggestion card below.
      if (e.actor === "scout" && [...inbox.values()].some((i) => i.kind === "skill" && Math.abs(i.ts - e.ts) < 3000)) continue;
      flush(); out.push({ key: `p${e.id}`, text: `${e.actor} ${d.text}`, node: <PostCard e={e} tasks={tasks} rx={rx.get(e.id)} /> });
    } else if (e.type === "plan.created") {
      flush(); out.push({ key: `plan${e.id}`, text: "plan " + tasks.map((t) => t.title).join(" "), node: <PlanCard e={e} tasks={tasks.filter((t) => d.taskIds?.includes(t.id))} events={events} /> });
    } else if (e.type === "resource.shared") {
      flush(); out.push({ key: `r${e.id}`, text: `${e.actor} shared ${d.path} ${d.note}`, node: <ShareCard e={e} /> });
    } else if (e.type === "inbox.created" && d.item.kind === "approval" && (inbox.get(d.item.id) ?? d.item).status !== "pending") {
      // Commands you already decided fold into one line.
      const it = inbox.get(d.item.id) ?? d.item, last = out[out.length - 1];
      if (last?.ran) { last.ran.push(it); last.text += ` ${it.title}`; }
      else { flush(); const ran = [it]; out.push({ key: `ran${e.id}`, text: it.title, ran, node: <RanFeed items={ran} /> }); }
    } else if (e.type === "inbox.created" && d.item.kind !== "mention") {
      flush(); out.push({ key: `i${e.id}`, text: `${d.item.title} ${JSON.stringify(d.item.detail)}`, node: <AskCard item={inbox.get(d.item.id) ?? d.item} events={events} /> });
    } else if (e.type === "tool.finished" && !d.cached) {
      flush(); out.push({ key: `t${e.id}`, text: `hook ${d.command}`, node: <HookCard e={e} /> });
    } else if (e.type === "squad.stopped") {
      flush(); out.push({ key: `st${e.id}`, text: "stopped", node: <StoppedCard e={e} /> });
    } else if (e.type === "squad.done") {
      flush(); out.push({ key: `d${e.id}`, text: "done finished", node: <DoneCard e={e} /> });
    } else if (["task.updated", "file.written", "review.comment", "memory.added", "connection.granted", "checkpoint.created", "skill.used", "tool.blocked",
      "agent.error", "tool.finished", "squad.paused", "squad.resumed", "automation.fired", "review.approved", "checkpoint.restored", "inbox.resolved", "recall.briefed", "agent.waiting"].includes(e.type)) {
      if (e.type === "task.updated" && !(d.task?.status === "done" || d.task?.status === "failed") ) continue;
      if (e.type === "task.updated" && !d.task?.parentId) continue;
      if (e.type === "inbox.resolved") continue;
      sys.push(e);
    }
  }
  flush();
  return out.reverse();
}

function PostHead({ actor, sub, ts }: { actor: string; sub?: ReactNode; ts: number }) {
  const { agentMap, openAgent } = useStore();
  const name = useNames();
  const a = agentMap[actor];
  const canOpen = actor !== "you" && actor !== "automation" && actor !== "evals";
  return <div className="ph">
    {canOpen ? <button className="ph-av" onClick={() => openAgent(actor)} title={`${name(actor)} · activity and options`}><Avatar id={actor} /></button> : <Avatar id={actor} />}
    <div style={{ minWidth: 0 }}>
      {canOpen ? <button className="ph-name" onClick={() => openAgent(actor)}>{name(actor)}</button> : <b>{name(actor)}</b>} {a && <span className={`chip ${actor === "atlas" ? "c-acc" : ""}`} style={{ marginLeft: 4 }}>{a.role}</span>}
      {sub && <div className="role">{sub}</div>}
    </div>
    <span className="t">{ago(ts)}</span>
  </div>;
}

type Rx = { emoji: string; by: string }[];
function Reactions({ e, rx }: { e: VEvent; rx: Rx }) {
  const name = useNames();
  const { toast } = useStore();
  const [open, setOpen] = useState(false);
  const groups = rx.reduce<Record<string, string[]>>((m, r) => { (m[r.emoji] ??= []).includes(r.by) || m[r.emoji].push(r.by); return m; }, {});
  const react = (emoji: string) => { setOpen(false); post(`/api/events/${e.id}/react`, { emoji }).catch((x) => toast(x.message)); };
  return <div className="rx">
    {Object.entries(groups).map(([em, by]) => <button key={em} className={`rx-chip ${by.includes("you") ? "mine" : ""}`} title={by.map(name).join(", ")} onClick={() => !by.includes("you") && react(em)}>
      <span className="rx-em">{em}</span>{by.length > 1 ? by.length : <span className="rx-by">{name(by[0])}</span>}</button>)}
    <span className="rx-add">
      <button className="rx-btn" onClick={() => setOpen((o) => !o)} aria-label="Add a reaction" title="React">☺︎+</button>
      {open && <span className="rx-pick" onMouseLeave={() => setOpen(false)}>{REACTIONS.map((em) => <button key={em} onClick={() => react(em)}>{em}</button>)}</span>}
    </span>
  </div>;
}

function PostCard({ e, tasks, rx = [] }: { e: VEvent; tasks: Task[]; rx?: Rx }) {
  const name = useNames();
  const mentions: string[] = e.data.mentions ?? [];
  const task = tasks.find((t) => t.id === e.data.taskId);
  const youTagged = mentions.includes("you");
  const isFirst = e.actor === "you" && mentions.includes("atlas") && !e.data.taskId;
  const sub = isFirst ? "dropped a task for the squad"
    : youTagged ? <>tagged <span className="tag you">@You</span>{task ? ` · on “${task.title}”` : ""}</>
    : mentions.length ? <>to {mentions.map((m) => <span key={m} className="tag">@{name(m)} </span>)}{task ? ` · ${task.title}` : ""}</>
    : task ? `on “${task.title}”` : e.type === "agent.note" ? "note" : undefined;
  return <div className={`card post ${youTagged && e.actor !== "you" ? "ask" : ""} ${e.actor === "you" ? "mine" : ""}`}>
    <PostHead actor={e.actor} sub={sub} ts={e.ts} />
    <div className="pb">{e.actor === "you" ? <Rich text={e.data.text} /> : <Fold max={260}><Md text={e.data.text} /></Fold>}</div>
    <Reactions e={e} rx={rx} />
  </div>;
}

function PlanCard({ e, tasks, events }: { e: VEvent; tasks: Task[]; events: VEvent[] }) {
  const said = [...events].reverse().find((x) => x.actor === "atlas" && x.type === "model.call" && x.ts <= e.ts + 50)?.data.said;
  const shared = events.filter((x) => x.type === "resource.shared").length;
  const posts = events.filter((x) => x.type === "post" && x.actor !== "you").length;
  const done = tasks.filter((t) => t.status === "done").length;
  return <div className="card post">
    <PostHead actor="atlas" sub="replying to your task" ts={e.ts} />
    <div className="pb">{said ? <Rich text={said} /> : null} Broke this into <b>{tasks.length} tasks</b> and assigned the squad.
      <div className="plan">{tasks.map((t, i) => <div key={t.id} className="task">
        <span className="n">{i + 1}</span><span style={{ minWidth: 0 }}>{t.title}</span><Avatar id={t.agent} size="xs" />
        <span className="st"><StatusChip status={t.status} /></span></div>)}</div>
    </div>
    <div className="pacts"><span>{done}/{tasks.length} done</span><span>{posts} posts</span><span>{shared} resources shared</span>
      <Link href="/build/">Watch it build →</Link></div>
  </div>;
}

function ShareCard({ e }: { e: VEvent }) {
  const name = useNames();
  const to: string[] = e.data.to ?? [];
  const url = previewUrl(e.squadId, e.data.path);
  const [gone, setGone] = useState(false);
  return <div className="card post">
    <PostHead actor={e.actor} sub={<>shared with {to.length ? to.map((t) => <span key={t} className="tag">@{name(t)} </span>) : "the squad"}</>} ts={e.ts} />
    <div className="pb">
      {e.data.note && <Rich text={e.data.note} />}
      <div className="shot">
        {IMG.test(e.data.path) && !gone ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={e.data.path} onError={() => setGone(true)} /></a>
          : <div style={{ width: 64, height: 64, borderRadius: 10, background: "var(--card)", border: "1px solid var(--line)", display: "grid", placeItems: "center", color: "var(--ink3)" }}><Icon name="file" size={26} /></div>}
        <div className="meta"><b style={{ color: "var(--ink)" }} className="mono">{e.data.path.split("/").pop()}</b><br />
          <span className="mono muted">{e.data.path}</span><br />{gone ? "No longer in the workspace (a checkpoint was restored or the file was removed)" : e.data.bytes ? `${(e.data.bytes / 1024).toFixed(1)} KB` : ""}<br />
          {!gone && <a className="btn sm" style={{ marginTop: 6 }} href={url} target="_blank" rel="noreferrer"><Icon name="external" size={12} />Open</a>}</div>
      </div>
    </div>
  </div>;
}

function HookCard({ e }: { e: VEvent }) {
  const name = useNames();
  const ok = e.data.exitCode === 0;
  const out = String(e.data.preview ?? "").trim().split("\n").slice(-4).join("\n");
  return <div className="card post">
    <PostHead actor="hook" sub={<>ran a command{e.data.machine ? <> on <b className="ink2">{e.data.machineLabel ?? e.data.machine}</b></> : null} for <span className="tag">@{name(e.data.for)}</span></>} ts={e.ts} />
    <div className="pb"><div className="toolcard"><span className="k">$</span> {e.data.command}{"\n"}
      {ok ? <span className="okc">✓ exit 0</span> : <span className="bad">✗ exit {e.data.exitCode}</span>} · {e.data.ms}ms{e.data.cached ? " · cached" : ""}
      {out && <>{"\n"}<span className="muted">{out}</span></>}</div></div>
  </div>;
}

function RanFeed({ items }: { items: InboxItem[] }) {
  const name = useNames();
  const [open, setOpen] = useState(false);
  const cmd = (i: InboxItem) => String(i.detail?.command ?? i.detail?.path ?? i.title);
  const denied = items.filter((i) => i.status === "denied").length;
  return <div className={`ran-feed ${open ? "open" : ""}`}>
    <button className="ran-line" onClick={() => setOpen(!open)} aria-expanded={open}>
      <span className="ran-lbl">{items.length === 1
        ? <>{items[0].status === "approved" ? "✓ Approved" : items[0].status === "denied" ? "✕ Denied" : "Dismissed"} for <b>{name(items[0].agent)}</b>: <code>{cmd(items[0])}</code></>
        : <>✓ {items.length - denied} commands approved{denied ? ` · ${denied} denied` : ""} <span className="ran-who">· {[...new Set(items.map((i) => name(i.agent)))].join(", ")}</span></>}</span>
      <span className="ran-chev"><Icon name="chevron" size={13} /></span></button>
    {open && <div className="ran-list">{items.map((i) => <div key={i.id} className={`ran-item ${i.status}`}>
      <span className="ran-ag">{name(i.agent)}</span><code title={cmd(i)}>{cmd(i)}</code><span className="ran-st">{i.status === "approved" ? "✓" : i.status === "denied" ? "✕" : "–"}</span></div>)}</div>}
  </div>;
}

function AskCard({ item, events }: { item: InboxItem; events: VEvent[] }) {
  const name = useNames();
  const plugPost = item.kind === "connection" ? events.find((x) => x.type === "post" && x.actor === "plug" && Math.abs(x.ts - item.ts) < 3000) : undefined;
  const pending = item.status === "pending";
  const actor = item.kind === "budget" ? "ledger" : item.kind === "approval" ? "hook" : item.agent;
  const sub = item.kind === "approval" ? <>asks <span className="tag you">@You</span> before running this for <span className="tag">@{name(item.agent)}</span></>
    : item.kind === "budget" ? <>paused an agent · tagged <span className="tag you">@You</span></>
    : <>tagged <span className="tag you">@You</span>{item.kind === "connection" ? ` · blocks @${name(item.detail.requestedBy)}` : ""}</>;
  return <div className={`card post ${pending ? "ask" : ""}`}>
    <PostHead actor={actor} sub={sub} ts={item.ts} />
    <div className="pb">
      {plugPost ? <Rich text={plugPost.data.text} /> : item.kind === "approval" ? <>{name(item.agent)} wants to {item.detail.command ? "run a command" : `write ${item.detail.path}`}.
        {item.risk === "high" && <span className="chip c-red" style={{ marginLeft: 6 }}>high risk</span>}</> : <Rich text={item.kind === "budget" ? item.detail.reason : item.title} />}
      <InboxActions item={item} />
    </div>
  </div>;
}

function DoneCard({ e }: { e: VEvent }) {
  const fresh = Date.now() - e.ts < 15_000;
  return <div className="card post done-card">
    {fresh && <Confetti />}
    <PostHead actor="atlas" sub="the squad finished" ts={e.ts} />
    <div className="pb">Every task is done. Review the changes, then approve them or ask for fixes.
      <div className="row" style={{ marginTop: 10, gap: 8 }}><Link href="/review/" className="btn sm pri">Review changes</Link><Link href="/runs/" className="btn sm">See the trace</Link></div></div>
  </div>;
}

function sysText(e: VEvent) { return `${e.actor} ${e.type} ${JSON.stringify(e.data).slice(0, 200)}`; }

function SysLine({ e }: { e: VEvent }) {
  const name = useNames();
  const d = e.data;
  const map: Record<string, [string, ReactNode]> = {
    "task.updated": [d.task?.status === "done" ? "check" : "x", <><b>{name(e.actor)}</b> {d.task?.status === "done" ? "finished" : "stopped"} “{d.task?.title}”{d.note && d.task?.status !== "done" ? ` · ${d.note}` : ""}</>],
    "file.written": ["file", <><b>{name(e.actor)}</b> {d.created ? "created" : "updated"} <span className="mono">{d.path}</span></>],
    "review.comment": ["review", <><b>{name(e.actor)}</b> commented on <span className="mono">{d.comment?.path}{d.comment?.line ? `:${d.comment.line}` : ""}</span>: {d.comment?.text}</>],
    "memory.added": ["memory", <><b>{name(e.actor)}</b> {d.memory?.status === "proposed" ? "proposed a workspace rule" : "recorded a decision"}: {d.text}</>],
    "connection.granted": ["connections", <><b>Plug</b> connected <b>{d.service}</b> for @{name(d.for)}</>],
    "checkpoint.created": ["runs", <>Checkpoint saved · {d.label}</>],
    "checkpoint.restored": ["runs", <>You restored checkpoint “{d.label}”</>],
    "skill.used": ["skills", <><b>{name(e.actor)}</b> loaded the <b>{d.name}</b> skill</>],
    "tool.blocked": ["warn", <><b>Hook</b> blocked <span className="mono">{d.command}</span> · {d.reason}</>],
    "agent.error": ["warn", <><b>{name(e.actor)}</b> hit an error: {d.error}</>],
    "tool.finished": ["terminal", <><b>Hook</b> served <span className="mono">{d.command}</span> from cache for @{name(d.for)}</>],
    "squad.paused": ["pause", <>You paused the squad</>], "squad.resumed": ["play", <>You resumed the squad</>],
    "automation.fired": ["automations", <>Automation <b>{d.name}</b> started this squad ({d.reason})</>],
    "review.approved": ["check", <>You approved the changes</>],
    "recall.briefed": ["memory", <><b>Recall</b> briefed @{name(d.to)} with {d.count} note{d.count === 1 ? "" : "s"} from the squad</>],
    "agent.waiting": ["pause", <><b>{name(e.actor)}</b> is waiting · {d.reason}</>],
  };
  const [icon, body] = map[e.type] ?? ["feed", e.type];
  return <div className={`sysline ${e.type === "agent.error" || e.type === "tool.blocked" ? "err" : ""}`}><span className="ic"><Icon name={icon} size={14} /></span><span style={{ minWidth: 0 }}>{body}</span><span className="t">{ago(e.ts)}</span></div>;
}

function SysGroup({ events }: { events: VEvent[] }) {
  const rev = [...events].reverse();
  if (rev.length <= 3) return <div>{rev.map((e) => <SysLine key={e.id} e={e} />)}</div>;
  return <div>{rev.slice(0, 2).map((e) => <SysLine key={e.id} e={e} />)}
    <details className="more"><summary>+ {rev.length - 2} more updates</summary>{rev.slice(2).map((e) => <SysLine key={e.id} e={e} />)}</details></div>;
}


/** A small, quiet celebration when a squad finishes (only right after it happens). */
function Confetti() {
  const bits = useMemo(() => Array.from({ length: 18 }, (_, i) => ({ a: (i / 18) * 360 + Math.random() * 14, d: 40 + Math.random() * 46, c: ["#4F46E5", "#16A34A", "#F59E0B", "#0EA5E9", "#DB2777"][i % 5], delay: Math.random() * 120 })), []);
  return <div className="confetti" aria-hidden>{bits.map((b, i) => <i key={i} style={{ background: b.c, animationDelay: `${b.delay}ms`, ["--tx" as any]: `${Math.cos(b.a * Math.PI / 180) * b.d}px`, ["--ty" as any]: `${Math.sin(b.a * Math.PI / 180) * b.d}px` }} />)}</div>;
}

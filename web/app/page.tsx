"use client";
import Link from "next/link";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Graph, useHandoffs, useLanes } from "@/components/Graph";
import { InboxActions } from "@/components/InboxActions";
import { ago, Avatar, Bar, Empty, Icon, Rich, StatusChip, Top, usd, useNames } from "@/components/ui";
import { post, previewUrl, type InboxItem, type Task, type VEvent } from "@/lib/api";
import { useSquad, useTick } from "@/lib/live";
import { useStore } from "@/lib/store";

const IMG = /\.(svg|png|jpe?g|gif|webp)$/i;
const EXAMPLES = [
  "Build a landing page for a coffee subscription, a Stripe checkout API, and write the docs",
  "Add a dark-mode toggle to the settings page and test it",
  "Write a CLI that converts CSV to JSON, with tests and a README",
];

export default function FeedPage() {
  useTick(10_000);
  const { squadId, setSquadId, squad: meta, agentMap } = useStore();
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
  const active = lanes.filter((l) => l.state === "working" || l.state === "waiting").map((l) => l.id);
  const status = !squad ? null : squad.paused ? "paused" : squad.status === "done" ? "done" : subs.some((t) => t.status === "blocked") ? "needs you" : "building";
  const elapsed = squad ? Date.now() - squad.created_at : 0;
  const p = root?.progress ?? 0;
  const eta = squad?.status !== "done" && p > 4 ? Math.round((elapsed * (100 - p)) / p / 60000) : null;
  const shared = events.filter((e) => e.type === "resource.shared").slice(-5).reverse();

  const items = useMemo(() => buildFeed(events, tasks, inbox), [events, tasks, inbox]);
  const shown = q ? items.filter((it) => it.text.toLowerCase().includes(q.toLowerCase())) : items;

  return <>
    <Top title={squad?.title ?? "Squad Feed"} chips={squad && <>
      <span className="chip c-acc">{lanes.filter((l) => agentMap[l.id]).length} agents</span>
      <span className="chip c-out"><span className={`live-dot ${status === "building" ? "" : "idle"}`} style={{ width: 6, height: 6, marginRight: 3 }} />{status}</span>
    </>}>
      <input className="search" placeholder="Search posts, agents, files…" value={q} onChange={(e) => setQ(e.target.value)} />
      {active.length > 0 && <div className="stack">{active.slice(0, 5).map((a) => <Avatar key={a} id={a} size="sm" />)}</div>}
    </Top>
    <div className="feedwrap">
      <section className="feed">
        <Composer squadId={squadId} running={!!squad && squad.status !== "done"} onNew={(id) => setSquadId(id)} />
        {!squadId && <div className="card pad"><Empty title="Drop a task to start a squad">
          <div style={{ margin: "6px 0 14px" }}>Atlas breaks it down, the squad claims the pieces and you watch it build here.</div>
          <div className="col" style={{ gap: 8, alignItems: "center" }}>{EXAMPLES.map((x) => <ExampleButton key={x} text={x} onNew={setSquadId} />)}</div>
        </Empty></div>}
        {shown.map((it) => <div key={it.key} className="rise">{it.node}</div>)}
        {squadId && !items.length && <div className="card pad"><Empty title="Loading the squad…" /></div>}
      </section>
      <aside className="side">
        <h3><span className={`live-dot ${status === "building" ? "" : "idle"}`} />Live build
          <span className="muted" style={{ fontWeight: 600, fontSize: 12, marginLeft: "auto" }}>{Math.round(p)}%{eta !== null ? ` · ETA ${eta < 1 ? "<1" : eta} min` : squad?.status === "done" ? " · finished" : ""}</span></h3>
        <Bar value={p} tone={squad?.status === "done" ? "green" : ""} />
        {squadId ? <Graph lanes={lanes} handoffs={handoffs} /> : <div className="graph" style={{ height: 200, display: "grid", placeItems: "center" }}><span className="muted">The squad appears here when you drop a task</span></div>}
        <div className="row" style={{ justifyContent: "space-between" }}>
          <b style={{ fontSize: 13.5 }}>Lanes</b>
          {squadId && <Link href="/build/" className="btn sm ghost">Open Live Build <Icon name="arrow" size={13} /></Link>}
        </div>
        {lanes.filter((l) => l.id !== "atlas" && (l.tasks.length || l.state !== "idle")).map((l) => <div key={l.id} className="lane">
          <Avatar id={l.id} size="sm" />
          <div className="info"><b>{name(l.id)}</b><div>{l.activity || "—"}</div></div>
          <div style={{ width: 90 }}><Bar value={l.progress} tone={l.state === "waiting" ? "coral" : l.state === "done" ? "green" : ""} /></div>
          <div className="pct">{Math.round(l.progress)}%</div>
        </div>)}
        {!lanes.some((l) => l.tasks.length) && <div className="hint">No lanes yet.</div>}
        <b style={{ fontSize: 13.5, marginTop: 4 }}>Shared resources</b>
        {shared.length ? shared.map((e) => <a key={e.id} className="res" href={previewUrl(e.squadId, e.data.path)} target="_blank" rel="noreferrer">
          <Avatar id={e.actor} size="xs" /><Icon name="arrow" size={12} />{(e.data.to ?? []).length ? (e.data.to as string[]).map((t) => <Avatar key={t} id={t} size="xs" />) : <span>all</span>}
          <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><b>{name(e.actor)}</b> shared <span className="mono">{e.data.path}</span></span>
          <span className="t">{ago(e.ts)}</span></a>) : <div className="hint">Files agents share with each other show up here.</div>}
        {squad && <div className="hint">Spent on this squad: <b className="ink2">{usd(cost)}</b>{meta?.origin?.startsWith("automation") ? " · started by an automation" : ""}</div>}
      </aside>
    </div>
  </>;
}

function ExampleButton({ text, onNew }: { text: string; onNew: (id: string) => void }) {
  const [busy, setBusy] = useState(false);
  return <button className="btn" disabled={busy} style={{ whiteSpace: "normal", maxWidth: 520 }}
    onClick={async () => { setBusy(true); const r = await post("/api/tasks", { text }); onNew(r.squadId); }}>{text}</button>;
}

function Composer({ squadId, running, onNew }: { squadId: string | null; running: boolean; onNew: (id: string) => void }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"post" | "task">("post");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const { toast } = useStore();
  const asTask = !squadId || mode === "task";
  const submit = async () => {
    const t = text.trim(); if (!t) return;
    setBusy(true); setErr(null);
    try {
      if (asTask) { const r = await post("/api/tasks", { text: t }); onNew(r.squadId); setMode("post"); }
      else await post("/api/posts", { squadId, text: t });
      setText("");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const upload = async (f: File) => {
    if (!squadId) return;
    if (f.size > 8 * 1024 * 1024) { setErr("Files up to 8 MB."); return; }
    const data = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.readAsDataURL(f); });
    await post("/api/uploads", { squadId, name: f.name, data, note: text.trim() }).then(() => { setText(""); toast(`Shared ${f.name} with the squad`); }).catch((e) => setErr(e.message));
  };
  return <div className="card composer">
    <Avatar id="you" size="sm" />
    <div style={{ flex: 1 }}>
      <textarea rows={Math.min(6, Math.max(1, text.split("\n").length))} value={text} onChange={(e) => setText(e.target.value)}
        placeholder={asTask ? "Drop a task for the squad… describe what to build" : "Message the squad… @Forge, @Pixel, @Atlas — or attach a file"}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }} />
      {err && <div className="err-box" style={{ marginTop: 6 }}>{err}</div>}
      {squadId && <div className="row" style={{ gap: 6, marginTop: 6 }}>
        <div className="seg"><button className={mode === "post" ? "on" : ""} onClick={() => setMode("post")}>Message this squad</button>
          <button className={mode === "task" ? "on" : ""} onClick={() => setMode("task")}>New task</button></div>
        {!running && mode === "post" && <span className="hint">This squad finished. Tagging an agent wakes it up.</span>}
      </div>}
    </div>
    <div className="acts2">
      <input ref={file} type="file" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
      <button className="btn sm" disabled={!squadId} title={squadId ? "Share a file or image with the squad" : "Start a squad first"} onClick={() => file.current?.click()}><Icon name="attach" size={13} />Attach</button>
      <button className="btn sm pri" disabled={busy || !text.trim()} onClick={submit}>{asTask ? "Drop task ↵" : "Post ↵"}</button>
    </div>
  </div>;
}

// ---------------------------------------------------------------------------
type Item = { key: string; text: string; node: ReactNode };

function buildFeed(events: VEvent[], tasks: Task[], inbox: Map<string, InboxItem>): Item[] {
  const out: Item[] = [];
  let sys: VEvent[] = [];
  const flush = () => { if (sys.length) { const g = sys; out.push({ key: `sys-${g[0].id}`, text: g.map(sysText).join(" "), node: <SysGroup events={g} /> }); sys = []; } };
  for (const e of events) {
    const d = e.data;
    if (e.type === "post" || e.type === "agent.note") {
      // Plug's tag is shown with its connect card below.
      if (e.actor === "plug" && [...inbox.values()].some((i) => i.kind === "connection" && Math.abs(i.ts - e.ts) < 3000)) continue;
      // Scout's note is shown with its suggestion card below.
      if (e.actor === "scout" && [...inbox.values()].some((i) => i.kind === "skill" && Math.abs(i.ts - e.ts) < 3000)) continue;
      flush(); out.push({ key: `p${e.id}`, text: `${e.actor} ${d.text}`, node: <PostCard e={e} tasks={tasks} /> });
    } else if (e.type === "plan.created") {
      flush(); out.push({ key: `plan${e.id}`, text: "plan " + tasks.map((t) => t.title).join(" "), node: <PlanCard e={e} tasks={tasks.filter((t) => d.taskIds?.includes(t.id))} events={events} /> });
    } else if (e.type === "resource.shared") {
      flush(); out.push({ key: `r${e.id}`, text: `${e.actor} shared ${d.path} ${d.note}`, node: <ShareCard e={e} /> });
    } else if (e.type === "inbox.created" && d.item.kind !== "mention") {
      flush(); out.push({ key: `i${e.id}`, text: `${d.item.title} ${JSON.stringify(d.item.detail)}`, node: <AskCard item={inbox.get(d.item.id) ?? d.item} events={events} /> });
    } else if (e.type === "tool.finished" && !d.cached) {
      flush(); out.push({ key: `t${e.id}`, text: `hook ${d.command}`, node: <HookCard e={e} /> });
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
  const { agentMap } = useStore();
  const name = useNames();
  const a = agentMap[actor];
  return <div className="ph">
    <Avatar id={actor} />
    <div style={{ minWidth: 0 }}>
      <b>{name(actor)}</b> {a && <span className={`chip ${actor === "atlas" ? "c-acc" : ""}`} style={{ marginLeft: 4 }}>{a.role}</span>}
      {sub && <div className="role">{sub}</div>}
    </div>
    <span className="t">{ago(ts)}</span>
  </div>;
}

function PostCard({ e, tasks }: { e: VEvent; tasks: Task[] }) {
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
    <div className="pb"><Rich text={e.data.text} /></div>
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
          : <div style={{ width: 64, height: 64, borderRadius: 10, background: "#fff", border: "1px solid var(--line)", display: "grid", placeItems: "center", color: "var(--ink3)" }}><Icon name="file" size={26} /></div>}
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
  return <div className="card post done-card" style={{ borderColor: "#BBF7D0", background: "#FBFEFC" }}>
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

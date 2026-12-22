"use client";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLanes } from "@/components/Graph";
import { ApproveAll } from "@/components/ApproveAll";
import { InboxActions } from "@/components/InboxActions";
import { Fold, Md } from "@/components/Md";
import { useTypeAnywhere } from "@/lib/drafts";
import { PauseButton, StopButton } from "@/components/StopButton";
import { ago, Avatar, clock, colorOf, Icon, Rich, Top, useNames } from "@/components/ui";
import { post, previewUrl, type InboxItem, type Task, type VEvent } from "@/lib/api";
import { useComposer } from "@/lib/compose";
import { useSquad, useTick } from "@/lib/live";
import { REACTIONS } from "@/lib/mood";
import { useStore } from "@/lib/store";

const IMG = /\.(svg|png|jpe?g|gif|webp)$/i;
const EXAMPLES = ["Build a landing page for a coffee subscription with a Stripe checkout", "Add a dark-mode toggle to the settings page and test it", "Write a CLI that converts CSV to JSON, with tests"];
const GROUP_MS = 3 * 60_000;

type Rx = { emoji: string; by: string }[];
type Msg =
  | { kind: "day"; key: string; label: string }
  | { kind: "msg"; key: string; e: VEvent; first: boolean; last: boolean; rx: Rx; task?: Task }
  | { kind: "file"; key: string; e: VEvent; first: boolean; last: boolean }
  | { kind: "ask"; key: string; e: VEvent; item: InboxItem }
  | { kind: "ran"; key: string; e: VEvent; items: InboxItem[] }
  | { kind: "sys"; key: string; e: VEvent; text: ReactNode; tone?: "good" | "bad" | "stop" };

const dayLabel = (ts: number) => {
  const d = new Date(ts), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  return d.toDateString() === t.toDateString() ? "Today" : d.toDateString() === y.toDateString() ? "Yesterday" : d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
};

function buildChat(events: VEvent[], tasks: Task[], name: (id: string) => string): Msg[] {
  const out: Msg[] = [];
  const inbox = new Map<string, InboxItem>();
  const rx = new Map<number, Rx>();
  for (const e of events) {
    if (e.type === "inbox.created") inbox.set(e.data.item.id, e.data.item);
    if (e.type === "inbox.resolved" && inbox.has(e.data.id)) inbox.set(e.data.id, { ...inbox.get(e.data.id)!, status: e.data.decision, response: e.data.response });
    if (e.type === "reaction") { const l = rx.get(e.data.to) ?? []; l.push({ emoji: e.data.emoji, by: e.actor }); rx.set(e.data.to, l); }
  }
  let day = "", prevActor = "", prevTs = 0;
  const push = (m: Msg, ts: number) => {
    const dl = dayLabel(ts); if (dl !== day) { day = dl; out.push({ kind: "day", key: `day-${ts}`, label: dl }); prevActor = ""; }
    out.push(m);
  };
  const bubble = (e: VEvent, kind: "msg" | "file") => {
    const first = e.actor !== prevActor || e.ts - prevTs > GROUP_MS;
    if (!first) { const p = out[out.length - 1]; if (p && (p.kind === "msg" || p.kind === "file")) p.last = false; }
    const m = kind === "msg" ? { kind, key: `m${e.id}`, e, first, last: true, rx: rx.get(e.id) ?? [], task: tasks.find((t) => t.id === e.data.taskId) } as Msg
      : { kind, key: `f${e.id}`, e, first, last: true } as Msg;
    push(m, e.ts); prevActor = e.actor; prevTs = e.ts;
  };
  const sys = (e: VEvent, text: ReactNode, tone?: "good" | "bad" | "stop") => { push({ kind: "sys", key: `s${e.id}`, e, text, tone }, e.ts); prevActor = ""; };
  for (const e of events) {
    const d = e.data;
    if (e.type === "post" || e.type === "agent.note") bubble(e, "msg");
    else if (e.type === "resource.shared" || e.type === "file.uploaded") bubble(e, "file");
    else if (e.type === "inbox.created" && d.item.kind !== "mention") {
      const item = inbox.get(d.item.id) ?? d.item;
      // Commands you already decided fold into one quiet line ("12 commands approved").
      if (item.kind === "approval" && item.status !== "pending") {
        const prev = out[out.length - 1];
        if (prev?.kind === "ran") prev.items.push(item); else push({ kind: "ran", key: `ran${e.id}`, e, items: [item] }, e.ts);
      } else push({ kind: "ask", key: `a${e.id}`, e, item }, e.ts);
      prevActor = "";
    }
    else if (e.type === "plan.created") sys(e, <><b>Atlas</b> split the work into {d.taskIds?.length ?? 0} task{d.taskIds?.length === 1 ? "" : "s"}</>);
    else if (e.type === "task.updated" && d.task?.parentId && (d.task.status === "done" || d.task.status === "failed"))
      sys(e, <><b>{name(d.task.agent)}</b> {d.task.status === "done" ? "finished" : d.task.status === "failed" && d.note === "stopped" ? "stopped" : "couldn't finish"} “{d.task.title}”</>, d.task.status === "done" ? "good" : d.note === "stopped" ? "stop" : "bad");
    else if (e.type === "squad.stopped") sys(e, <><b>You</b> stopped the squad · files and messages kept</>, "stop");
    else if (e.type === "squad.restarted") sys(e, <><b>You</b> restarted the squad</>, "good");
    else if (e.type === "squad.done") sys(e, <>The squad finished · <Link href="/review/">Review the changes</Link></>, "good");
    else if (e.type === "squad.paused" || e.type === "squad.resumed") sys(e, <>Squad {e.type === "squad.paused" ? "paused" : "resumed"}</>);
  }
  return out;
}

export default function ChatPage() {
  useTick(15_000);
  const { squads, squadId, setSquadId, agentMap } = useStore();
  const { events, tasks, squad } = useSquad(squadId);
  const name = useNames();
  const lanes = useLanes(tasks, events);
  const busyN = lanes.filter((l) => l.state === "working" || l.state === "waiting" || l.state === "paused").length;
  const msgs = useMemo(() => buildChat(events, tasks, name), [events, tasks, name]);
  const typing = lanes.filter((l) => l.state === "working" && l.id !== "you").map((l) => l.id);
  const waiting = lanes.filter((l) => l.state === "waiting").map((l) => l.id);
  const members = lanes.filter((l) => agentMap[l.id]).map((l) => l.id);
  const [find, setFind] = useState("");
  const list = squads.filter((s) => !find || s.title.toLowerCase().includes(find.toLowerCase()));
  const lastMine = [...events].reverse().find((e) => e.type === "post");
  const pending = msgs.flatMap((m) => (m.kind === "ask" && m.item.kind === "approval" && m.item.status === "pending" ? [m.item] : []));

  return <>
    <Top title="Squad Chat" sub="Talk to your squad like a group chat">
      <Link href="/" className="btn sm ghost"><Icon name="feed" size={14} /> Feed view</Link>
    </Top>
    <div className="chat-wrap">
      <aside className="chat-list" aria-label="Conversations">
        <div className="cl-head">
          <input className="in" placeholder="Search chats…" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Search chats" />
          <button className="btn sm pri cl-new" onClick={() => setSquadId(null)} title="Start a new squad"><Icon name="plus" size={14} />New</button>
        </div>
        <div className="cl-items">
          {list.map((s, i) => {
            const on = s.id === squadId;
            return <button key={s.id} className={`cl-item ${on ? "on" : ""}`} style={{ animationDelay: `${Math.min(i, 12) * 30}ms` }} onClick={() => setSquadId(s.id)}>
              <span className="cl-av"><Avatar id="atlas" size="sm" />{s.status !== "done" && s.status !== "stopped" && <i className="cl-live" />}</span>
              <span className="cl-txt">
                <span className="cl-top"><b>{s.title}</b><small>{ago(s.created_at)}</small></span>
                <span className="cl-sub">{on && lastMine ? <>{name(lastMine.actor)}: {String(lastMine.data.text ?? "").slice(0, 60)}</> : s.status === "done" ? "Finished" : s.status === "stopped" ? "Stopped" : "Building…"}</span>
              </span>
              {s.pending ? <span className="badge hot">{s.pending}</span> : null}
            </button>;
          })}
          {!list.length && <div className="hint" style={{ padding: 14 }}>{find ? "No chats match." : "No chats yet. Start one with New."}</div>}
        </div>
      </aside>
      <section className="chat-main">
        {squadId && squad ? <>
          <header className="ch-head">
            <div className="ch-stack">{members.slice(0, 5).map((m, i) => <span key={m} style={{ zIndex: 10 - i }}><Avatar id={m} size="sm" live={typing.includes(m)} wait={waiting.includes(m)} /></span>)}</div>
            <div className="ch-title"><b>{squad.title}</b>
              <small>{typing.length ? <span className="ch-typing">{typing.map(name).join(", ")} {typing.length > 1 ? "are" : "is"} working…</span> : waiting.length ? `${waiting.map(name).join(", ")} waiting on you` : `${members.length} members · ${squad.status === "done" ? "finished" : squad.status}`}</small></div>
            <div className="ch-acts"><PauseButton squad={squad} busy={busyN} compact /><StopButton squad={squad} busy={busyN} compact /><Link className="btn sm ghost" href="/build/"><Icon name="build" size={14} /> Live Build</Link></div>
          </header>
          <Thread msgs={msgs} typing={typing} squadId={squadId} />
          <ApproveAll squadId={squadId} count={pending.length} high={pending.filter((i) => i.risk === "high").length} compact />
          <ChatComposer squadId={squadId} members={members} stopped={squad.status === "stopped"} done={squad.status === "done"} />
        </> : squadId ? <div className="ch-empty"><span className="ch-dots"><i /><i /><i /></span></div>
        : <NewChat />}
      </section>
    </div>
  </>;
}

function NewChat() {
  return <>
    <div className="ch-welcome">
      <div className="cw-orb"><Avatar id="atlas" size="lg" /><i /><i /></div>
      <h2>What should the squad build?</h2>
      <p>Describe it and Atlas splits it up. Pixel, Forge, Sentinel and Scribe pick up the pieces and talk you through it here.</p>
      <div className="cw-ex">{EXAMPLES.map((x, i) => <ExampleChip key={x} text={x} i={i} />)}</div>
    </div>
    <ChatComposer squadId={null} members={[]} />
  </>;
}

function ExampleChip({ text, i }: { text: string; i: number }) {
  const { setSquadId } = useStore();
  const [busy, setBusy] = useState(false);
  return <button className="cw-chip" style={{ animationDelay: `${200 + i * 90}ms` }} disabled={busy}
    onClick={async () => { setBusy(true); const r = await post("/api/tasks", { text }); setSquadId(r.squadId); }}>{text}</button>;
}

function Thread({ msgs, typing, squadId }: { msgs: Msg[]; typing: string[]; squadId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const known = useRef<Set<string> | null>(null);
  const [unseen, setUnseen] = useState(0);
  const atBottom = useRef(true);
  // Messages already there when the chat opens don't animate; new ones do.
  useEffect(() => { known.current = null; setUnseen(0); atBottom.current = true; }, [squadId]);
  if (known.current === null && msgs.length) known.current = new Set(msgs.map((m) => m.key));
  const fresh = (k: string) => !!known.current && !known.current.has(k);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const last = msgs[msgs.length - 1];
    if (last && last.kind === "msg" && last.e.actor === "you") { atBottom.current = true; setUnseen(0); } // what you send always shows
    if (atBottom.current) el.scrollTo({ top: el.scrollHeight, behavior: known.current && msgs.length > known.current.size ? "smooth" : "auto" });
    else setUnseen((n) => n + 1);
  }, [msgs.length, typing.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = () => { const el = ref.current!; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 140; if (atBottom.current) setUnseen(0); };
  const down = () => { ref.current?.scrollTo({ top: ref.current.scrollHeight, behavior: "smooth" }); setUnseen(0); };
  const name = useNames();
  return <div className="ch-thread-wrap">
    <div className="ch-thread" ref={ref} onScroll={onScroll} role="log" aria-live="polite">
      {!msgs.length && <div className="hint" style={{ textAlign: "center", padding: 30 }}>No messages yet.</div>}
      {msgs.map((m) => <Row key={m.key} m={m} fresh={fresh(m.key)} />)}
      {typing.length > 0 && <div className="ch-row them typing-row" key={typing.join()}>
        <span className="ch-avcol"><Avatar id={typing[0]} size="sm" live /></span>
        <div><div className="ch-name" style={{ color: colorOf(typing[0]) }}>{typing.map(name).join(", ")}</div>
          <div className="bubble typing" aria-label={`${typing.map(name).join(", ")} working`}><i /><i /><i /></div></div>
      </div>}
    </div>
    {unseen > 0 && <button className="ch-new" onClick={down}>↓ New messages</button>}
  </div>;
}

function Row({ m, fresh }: { m: Msg; fresh: boolean }) {
  const name = useNames();
  const { openAgent } = useStore();
  if (m.kind === "day") return <div className="ch-day"><span>{m.label}</span></div>;
  if (m.kind === "sys") return <div className={`ch-sys ${m.tone ?? ""} ${fresh ? "fresh" : ""}`}><span>{m.text}</span><time>{clock(m.e.ts)}</time></div>;
  if (m.kind === "ran") return <RanGroup items={m.items} fresh={fresh} />;
  if (m.kind === "ask" && m.item.kind === "approval") return <div className={`ch-row them first last ${fresh ? "fresh" : ""}`}>
    <span className="ch-avcol"><Avatar id={m.item.agent} size="sm" /></span>
    <div className="ch-col"><div className="ch-name" style={{ color: colorOf(m.item.agent) }}>{name(m.item.agent)} · wants to run</div>
      <ApprovalBubble item={m.item} /></div>
  </div>;
  if (m.kind === "ask") return <div className={`ch-row them ${fresh ? "fresh" : ""}`}>
    <span className="ch-avcol"><Avatar id={m.item.agent} size="sm" /></span>
    <div className="ch-col"><div className="ch-name" style={{ color: colorOf(m.item.agent) }}>{name(m.item.agent)} · needs you</div>
      <div className={`bubble ask ${m.item.status === "pending" ? "pending" : ""}`}><b>{m.item.title}</b><InboxActions item={m.item} /></div></div>
  </div>;
  const e = m.e, mine = e.actor === "you";
  const canOpen = !mine && e.actor !== "automation";
  const av = <span className="ch-avcol">{m.first && !mine ? (canOpen ? <button className="ch-avbtn" onClick={() => openAgent(e.actor)} title={`${name(e.actor)} · activity`}><Avatar id={e.actor} size="sm" /></button> : <Avatar id={e.actor} size="sm" />) : null}</span>;
  const head = m.first && !mine ? <div className="ch-name" style={{ color: colorOf(e.actor) }}>{name(e.actor)}{m.kind === "msg" && m.task ? <span className="ch-on"> · {m.task.title}</span> : null}</div> : null;
  const cls = `ch-row ${mine ? "mine" : "them"} ${m.first ? "first" : ""} ${m.last ? "last" : ""} ${fresh ? "fresh" : ""}`;
  if (m.kind === "file") {
    const p: string = e.data.path ?? e.data.name ?? "file";
    return <div className={cls}>{av}<div className="ch-col">{head}
      <a className="bubble file" href={previewUrl(e.squadId, p)} target="_blank" rel="noreferrer">
        {IMG.test(p) ? <img src={previewUrl(e.squadId, p)} alt={p} loading="lazy" /> : <span className="fi"><Icon name="file" size={18} /></span>}
        <span className="fn"><b>{p.split("/").pop()}</b><small>{e.data.note || (e.type === "file.uploaded" ? "uploaded" : "shared with the squad")}</small></span>
      </a><time className="ch-time">{clock(e.ts)}</time></div></div>;
  }
  return <div className={cls}>{av}<div className="ch-col">{head}
    <div className="bubble">{mine ? <Rich text={e.data.text ?? ""} /> : <Fold><Md text={e.data.text ?? ""} /></Fold>}</div>
    <Reacts e={e} rx={m.rx} mine={mine} />
    {m.last && <time className="ch-time">{clock(e.ts)}</time>}
  </div></div>;
}

const cmdOf = (i: InboxItem) => String(i.detail?.command ?? i.detail?.path ?? i.title.replace(/^Run `|`$/g, ""));

function RanGroup({ items, fresh }: { items: InboxItem[]; fresh: boolean }) {
  const name = useNames();
  const [open, setOpen] = useState(false);
  const denied = items.filter((i) => i.status === "denied").length;
  const who = [...new Set(items.map((i) => name(i.agent)))];
  const label = items.length === 1
    ? <>{items[0].status === "approved" ? "✓ Approved" : items[0].status === "denied" ? "✕ Denied" : "Dismissed"} <b>{who[0]}</b>: <code>{cmdOf(items[0])}</code></>
    : <>✓ {items.length - denied} command{items.length - denied === 1 ? "" : "s"} approved{denied ? ` · ${denied} denied` : ""} <span className="ran-who">· {who.join(", ")}</span></>;
  return <div className={`ch-ran ${fresh ? "fresh" : ""} ${open ? "open" : ""}`}>
    <button className="ran-line" onClick={() => setOpen(!open)} aria-expanded={open} title={open ? "Hide commands" : "Show commands"}>
      <span className="ran-lbl">{label}</span><span className="ran-chev"><Icon name="chevron" size={13} /></span></button>
    {open && <div className="ran-list">{items.map((i) => <div key={i.id} className={`ran-item ${i.status}`}>
      <span className="ran-ag" style={{ color: colorOf(i.agent) }}>{name(i.agent)}</span><code title={cmdOf(i)}>{cmdOf(i)}</code>
      <span className="ran-st">{i.status === "approved" ? "✓" : i.status === "denied" ? "✕" : "–"}</span></div>)}</div>}
  </div>;
}

function ApprovalBubble({ item }: { item: InboxItem }) {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const [wide, setWide] = useState(false);
  const d = item.detail ?? {};
  const go = (decision: string, data?: Record<string, string>) => { setBusy(true); post(`/api/inbox/${item.id}/resolve`, { decision, data }).catch((x) => { toast(x.message); setBusy(false); }); };
  return <div className={`bubble appr ${item.risk === "high" ? "high" : ""}`}>
    <button className={`appr-cmd ${wide ? "wide" : ""}`} onClick={() => setWide(!wide)} title={wide ? "Collapse" : "Show the whole command"}>
      {d.machine && <span className="k">{String(d.target ?? d.machine)}</span>}<span className="k">$</span>{cmdOf(item)}</button>
    {(d.reason || item.risk === "high") && <div className="appr-why">{item.risk === "high" && <span className="chip c-coral">high risk</span>} {d.reason ? String(d.reason) : ""}</div>}
    <div className="appr-acts">
      <button className="btn xs pri" disabled={busy} onClick={() => go("approved")}><Icon name="check" size={12} />Approve</button>
      {d.taskId && d.command && <button className="btn xs" disabled={busy} onClick={() => go("approved", { scope: "task" })}>For this task</button>}
      <button className="btn xs ghost" disabled={busy} onClick={() => go("denied")}>Deny</button>
    </div>
  </div>;
}

function Reacts({ e, rx, mine }: { e: VEvent; rx: Rx; mine: boolean }) {
  const { toast } = useStore();
  const name = useNames();
  const groups = rx.reduce<Record<string, string[]>>((m, r) => { (m[r.emoji] ??= []).includes(r.by) || m[r.emoji].push(r.by); return m; }, {});
  const react = (em: string) => post(`/api/events/${e.id}/react`, { emoji: em }).catch((x) => toast(x.message));
  return <>
    {Object.keys(groups).length > 0 && <div className={`ch-rx ${mine ? "mine" : ""}`}>{Object.entries(groups).map(([em, by]) =>
      <button key={em} className={`ch-rxc ${by.includes("you") ? "mine" : ""}`} title={by.map(name).join(", ")} onClick={() => !by.includes("you") && react(em)}>{em}{by.length > 1 && <small>{by.length}</small>}</button>)}</div>}
    <div className={`ch-quick ${mine ? "mine" : ""}`} role="group" aria-label="React">{REACTIONS.slice(0, 6).map((em) =>
      <button key={em} onClick={() => react(em)} aria-label={`React ${em}`}>{em}</button>)}</div>
  </>;
}

function ChatComposer({ squadId, members, stopped, done }: { squadId: string | null; members: string[]; stopped?: boolean; done?: boolean }) {
  const { setSquadId, toast, agentMap } = useStore();
  const name = useNames();
  const asTask = !squadId;
  const { text, setText, staged, unstage, upload, submit, busy, err } = useComposer(squadId, asTask, setSquadId, toast);
  const box = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [flying, setFlying] = useState(false);
  const [drag, setDrag] = useState(false);
  const [pick, setPick] = useState(0);
  useTypeAnywhere(box, squadId ?? "new");
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    el.style.height = "auto"; const h = Math.max(24, el.scrollHeight), max = 220;
    el.style.height = `${Math.min(h, max)}px`; el.style.overflowY = h > max ? "auto" : "hidden";
  }, [text]);
  // @mentions: suggest agents for the word being typed.
  const at = /(^|\s)@(\w*)$/.exec(text);
  const pool = [...new Set([...members, ...Object.keys(agentMap)])].filter((id) => id !== "you");
  const label = (id: string) => (id === "all" ? "all" : name(id));
  const sugg = at ? (asTask ? pool : ["all", ...pool]).filter((id) => label(id).toLowerCase().startsWith(at[2].toLowerCase())).slice(0, 7) : [];
  const insert = (id: string) => { setText(text.replace(/@(\w*)$/, `@${label(id)} `)); setPick(0); box.current?.focus(); };
  const send = async () => {
    if (!text.trim()) return;
    setFlying(true); setTimeout(() => setFlying(false), 650);
    await submit();
    box.current?.focus();
  };
  return <div className={`ch-compose ${drag ? "drag" : ""}`}
    onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setDrag(true); } }} onDragLeave={() => setDrag(false)}
    onDrop={(e) => { const fs = [...e.dataTransfer.files]; if (fs.length) { e.preventDefault(); upload(fs); } setDrag(false); }}>
    {sugg.length > 0 && <div className="ch-mention" role="listbox" aria-label="Mention an agent">{sugg.map((id, i) =>
      <button key={id} role="option" aria-selected={i === pick} className={i === pick ? "on" : ""} onMouseDown={(e) => { e.preventDefault(); insert(id); }}>
        {id === "all" ? <><span className="ch-allic"><Icon name="agents" size={13} /></span><b>all</b><small>Everyone in this squad</small></>
          : <><Avatar id={id} size="xs" /><b>{name(id)}</b><small>{agentMap[id]?.role ?? ""}</small></>}</button>)}</div>}
    {staged.length > 0 && <div className="ch-att">{staged.map((f) => <span key={f.name} className="att-chip"><Icon name="file" size={12} />{f.name}
      <button aria-label={`Remove ${f.name}`} onClick={() => unstage(f)}>×</button></span>)}</div>}
    {err && <div className="err-box">{err}</div>}
    {(stopped || done) && <div className="hint ch-note">{stopped ? "This squad is stopped. Any message wakes it: Atlas answers, or the agent you tag." : "This squad finished. Keep talking: Atlas answers, or the agent you tag."}</div>}
    <div className="ch-bar">
      <input ref={file} type="file" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) upload(fs); e.target.value = ""; }} />
      <button className="ch-ic" onClick={() => file.current?.click()} aria-label={asTask ? "Attach files to this task" : "Share a file with the squad"} title="Attach"><Icon name="attach" size={18} /></button>
      <textarea ref={box} rows={1} data-no-draft value={text} onChange={(e) => { setText(e.target.value); setPick(0); }} aria-label="Message"
        placeholder={asTask ? "Describe a task to start a new squad…" : "Message the squad… Atlas answers, @ tags an agent, @all tags everyone"}
        onPaste={(e) => { const fs = [...e.clipboardData.files]; if (fs.length) { e.preventDefault(); upload(fs); } }}
        onKeyDown={(e) => {
          if (sugg.length) {
            if (e.key === "ArrowDown") { e.preventDefault(); setPick((p) => (p + 1) % sugg.length); return; }
            if (e.key === "ArrowUp") { e.preventDefault(); setPick((p) => (p - 1 + sugg.length) % sugg.length); return; }
            if (e.key === "Tab" || e.key === "Enter") { e.preventDefault(); insert(sugg[pick] ?? sugg[0]); return; }
          }
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
        }} />
      <button className={`ch-send ${text.trim() ? "ready" : ""} ${flying ? "fly" : ""}`} disabled={busy || !text.trim()} onClick={send} aria-label={asTask ? "Start the squad" : "Send"}>
        <Icon name="send" size={18} /></button>
    </div>
  </div>;
}

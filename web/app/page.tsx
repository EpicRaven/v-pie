"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Flow } from "@/components/Flow";
import { InboxActions } from "@/components/InboxActions";
import { Avatar, Rich, ago, nameOf } from "@/components/ui";
import { api, type VEvent } from "@/lib/api";
import { useEvents, useSquad } from "@/lib/live";

export default function FeedPage() {
  const [squads, setSquads] = useState<any[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const loadSquads = () => api("/api/squads").then((s) => { setSquads(s); setSel((cur) => cur ?? localStorage.getItem("vpie.squad") ?? s[0]?.id ?? null); });
  useEffect(() => { loadSquads(); }, []);
  useEffect(() => { if (sel) localStorage.setItem("vpie.squad", sel); }, [sel]);
  useEvents((e) => { if (e.type === "squad.created" || e.type === "squad.done") loadSquads(); });
  const { events, tasks, squad } = useSquad(sel);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [events.length]);

  const resolved = useMemo(() => new Map(events.filter((e) => e.type === "inbox.resolved").map((e) => [e.data.id, e.data])), [events]);
  const newTask = !sel;

  const submit = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      if (newTask) { const { squadId } = await api("/api/tasks", { method: "POST", body: { text } }); setSel(squadId); loadSquads(); }
      else await api("/api/posts", { method: "POST", body: { squadId: sel, text } });
      setText("");
    } finally { setBusy(false); }
  };

  return <>
    <div className="top">
      <h1>{squad?.title ?? "New task"}</h1>
      {squad && <span className={`chip ${squad.status === "done" ? "ok" : "accent"}`}>{squad.status === "done" ? "done" : "building"}</span>}
      <span className="grow" />
      {squads.length > 0 && <select className="input" style={{ width: 260 }} value={sel ?? ""} onChange={(e) => setSel(e.target.value || null)}>
        <option value="">+ New task</option>
        {squads.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
      </select>}
    </div>
    <div className="feedwrap">
      <section className="feed">
        {newTask && <div style={{ textAlign: "center", padding: "40px 0 10px" }}>
          <div style={{ fontSize: 22, fontWeight: 650 }}>What should the squad build?</div>
          <div className="sub" style={{ marginTop: 6 }}>Atlas splits it into tasks, the agents claim them, and you watch it happen.</div>
        </div>}
        {events.map((e) => <FeedItem key={e.id} e={e} resolved={resolved.get(e.data?.item?.id)} />)}
        <div ref={end} />
        <div className="card composer" style={{ position: "sticky", bottom: 0, boxShadow: "0 6px 24px rgba(31,36,48,.06)" }}>
          <Avatar id="you" />
          <textarea placeholder={newTask ? "Describe the task… e.g. Build a pricing page, add Stripe checkout and write the docs" : "Message the squad… use @Forge, @Pixel, @Atlas"}
            value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(); }} />
          <button className="btn primary" disabled={busy || !text.trim()} onClick={submit}>{newTask ? "Drop task" : "Send"}</button>
        </div>
      </section>
      <aside className="flowside">{sel ? <Flow tasks={tasks} events={events} status={squad?.status} /> : <div className="empty">The build flow appears here once you drop a task.</div>}</aside>
    </div>
  </>;
}

function FeedItem({ e, resolved }: { e: VEvent; resolved?: any }) {
  const d = e.data ?? {};
  const sys = (icon: string, body: React.ReactNode) => <div className="sys"><span className="ic">{icon}</span><Avatar id={e.actor} size="sm" /><span style={{ flex: 1 }}>{body}</span><span className="muted">{ago(e.ts)}</span></div>;
  switch (e.type) {
    case "post": {
      const asksYou = (d.mentions ?? []).includes("you") && e.actor !== "you";
      return <div className={`card post ${asksYou ? "ask" : ""}`}><Avatar id={e.actor} />
        <div style={{ flex: 1, minWidth: 0 }}><div className="h"><b>{nameOf(e.actor)}</b><span className="muted" style={{ fontSize: 12 }}>{ago(e.ts)}</span></div>
          <div className="t"><Rich text={String(d.text ?? "")} /></div></div></div>;
    }
    case "inbox.created": {
      const it = d.item;
      if (!it || it.kind === "mention") return null;
      const item = resolved ? { ...it, status: resolved.decision, response: resolved.response } : it;
      return <div className="card pad ask">
        <div className="row" style={{ marginBottom: 10 }}><Avatar id={it.agent} size="sm" /><b>{it.title}</b>
          <span className={`chip ${it.risk === "high" ? "err" : it.risk === "medium" ? "warn" : ""}`}>{it.kind}</span></div>
        {it.detail?.reason && <div className="sub" style={{ marginBottom: 10 }}>{it.detail.reason}{it.detail.policyReason ? ` · ${it.detail.policyReason}` : ""}</div>}
        <InboxActions item={item} />
      </div>;
    }
    case "task.created": return e.data.task.parentId ? sys("→", <>Atlas assigned <b>{d.task.title}</b> to {nameOf(d.task.agent)}</>) : null;
    case "task.updated": return d.task.status === "done" && d.task.parentId ? sys("✓", <><b>{nameOf(e.actor)}</b> finished {d.task.title}</>)
      : d.task.status === "failed" ? sys("!", <span style={{ color: "var(--err)" }}>{d.task.title} failed{d.note ? `: ${d.note}` : ""}</span>) : null;
    case "tool.finished": return <div className="sys"><span className="ic">›</span><Avatar id="hook" size="sm" />
      <span style={{ flex: 1, minWidth: 0 }}>Hook ran <code className="mono">{d.command}</code> for {nameOf(d.for)} · exit {d.exitCode}{d.cached ? " · cached" : ` · ${d.ms}ms`}</span><span className="muted">{ago(e.ts)}</span></div>;
    case "resource.shared": return sys("⇄", <>{nameOf(e.actor)} shared <code className="mono">{d.path}</code> with {(d.to ?? []).map(nameOf).join(", ")}</>);
    case "memory.added": return sys("≡", <>{nameOf(e.actor)} saved a decision: <i>{d.text}</i></>);
    case "connection.granted": return sys("⌁", <>Plug connected <b>{d.service}</b> for {nameOf(d.for)}</>);
    case "agent.error": return sys("!", <span style={{ color: "var(--err)" }}>{nameOf(e.actor)}: {d.error}</span>);
    case "squad.done": return <div className="card pad" style={{ textAlign: "center", color: "var(--ok)", fontWeight: 600 }}>Squad finished ✓</div>;
    default: return null;
  }
}

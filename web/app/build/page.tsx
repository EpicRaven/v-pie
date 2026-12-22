"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Graph, layout, useHandoffs, useLanes } from "@/components/Graph";
import { AgentControls } from "@/components/AgentControls";
import { PauseButton, StopButton, useHalt } from "@/components/StopButton";
import { InboxActions } from "@/components/InboxActions";
import { ago, Avatar, Bar, Empty, Icon, Modal, Rich, Top, useNames, since } from "@/components/ui";
import { api, post, previewUrl, type InboxItem } from "@/lib/api";
import { useSquad, useTick } from "@/lib/live";
import { useStore } from "@/lib/store";

const H = 690;
const SYS_LABEL: Record<string, string> = { hook: "Shell · tests · git", plug: "MCP connections", ledger: "Budget guard", scout: "Skill scout", recall: "Memory briefings" };

export default function LiveBuild() {
  useTick(4000);
  const { squadId, squad: meta, openAgent } = useStore();
  const { events, tasks, squad } = useSquad(squadId);
  const lanes = useLanes(tasks, events);
  const busyN = lanes.filter((l) => l.state === "working" || l.state === "waiting" || l.state === "paused").length;
  const halted = useHalt(squad?.status);
  const handoffs = useHandoffs(events);
  const name = useNames();
  const builders = lanes.filter((l) => !["atlas", "hook", "plug", "ledger"].includes(l.id)).length;
  const W = Math.max(860, (builders + 1) * 212);
  const pos = layout(lanes, "tree", W, H);
  const [files, setFiles] = useState<{ path: string; bytes: number }[] | null>(null);
  const working = lanes.filter((l) => l.state === "working" || l.state === "waiting").length;
  const last = [...events].reverse().find((e) => e.type === "resource.shared" || e.type === "file.written" || e.type === "tool.finished");

  const openPreview = async () => {
    const fs = await api<{ path: string; bytes: number }[]>(`/api/squads/${squadId}/files`);
    const index = fs.find((f) => /(^|\/)index\.html$/.test(f.path));
    if (index) window.open(previewUrl(squadId!, index.path), "_blank"); else setFiles(fs);
  };

  if (!squadId) return <><Top title="Live build" /><div className="page"><div className="card"><Empty title="No squad yet">Drop a task in the <Link className="tag" href="/">Squad Feed</Link> and watch the squad build here.</Empty></div></div></>;

  return <>
    <Top title="Live build" chips={<><span className="chip c-acc">{meta?.title ?? squad?.title}</span><span className="chip">{working} agent{working === 1 ? "" : "s"} working</span></>}>
      <PauseButton squad={squad} busy={busyN} />
      <StopButton squad={squad} busy={busyN} />
      <Link className="btn" href="/runs/">Trace</Link>
      <button className="btn pri" onClick={openPreview}><Icon name="external" size={13} />Open preview</button>
    </Top>
    <div className={`lbwrap ${halted ? "halting" : ""} ${squad?.status === "stopped" ? "is-stopped" : ""}`}>
      <div className="stage">
        <div style={{ position: "relative", width: W, height: H, margin: "0 auto" }}>
          <Graph lanes={lanes} handoffs={handoffs} kind="tree" width={W} height={H} node={30} />
          {lanes.filter((l) => l.id !== "atlas" && pos[l.id]).map((l, i) => {
            const t = l.tasks.find((x) => x.status !== "done") ?? l.tasks[0];
            return <div key={l.id} className={`ncard st-${l.state}`} style={{ left: pos[l.id].x, top: pos[l.id].y + 58, animationDelay: `${120 + i * 60}ms` }}
              role="button" tabIndex={0} onClick={() => openAgent(l.id)} onKeyDown={(e) => e.key === "Enter" && openAgent(l.id)} title="Click for activity and options">
              <b>{t?.title ?? SYS_LABEL[l.id] ?? "Standing by"}</b>
              <div className={`muted ${l.state === "failed" ? "err-line" : ""}`}>{l.activity || "—"}</div>
              {l.state === "stopped" && <span className="chip" style={{ marginTop: 6 }}>■ stopped</span>}
              {l.state === "failed" && <span className="chip" style={{ marginTop: 6, background: "var(--red-s)", color: "var(--red)" }}>failed · click to retry</span>}
              {l.state === "waiting" && <span className="chip c-coral" style={{ marginTop: 6 }}>needs you</span>}
              {l.state === "paused" && <span className="chip st-paused" style={{ marginTop: 6 }}>❚❚ paused</span>}
              <div className="ncard-ctl"><AgentControls squadId={squadId} lane={l} name={name(l.id)} size="xs" /></div>
              <div style={{ marginTop: 7 }} className={l.state === "working" ? "bar-run" : ""}><Bar value={l.progress} tone={l.state === "waiting" ? "coral" : l.state === "done" ? "green" : ""} /></div>
            </div>;
          })}
        </div>
        {last && <div className="ticker">{name(last.actor)} {last.type === "resource.shared" ? `→ ${(last.data.to ?? []).map(name).join(", ") || "all"}: shared ${last.data.path}` : last.type === "file.written" ? `wrote ${last.data.path}` : `ran ${last.data.command}`} · {ago(last.ts) === "just now" ? "just now" : `${since(last.ts)}`}</div>}
      </div>
      <SquadChat squadId={squadId} events={events} />
    </div>
    {files && <Modal title="Workspace files" onClose={() => setFiles(null)} foot={<button className="btn" onClick={() => setFiles(null)}>Close</button>}>
      <div className="hint" style={{ marginBottom: 10 }}>No index.html yet, so there's nothing to preview as a page. Open any file:</div>
      {files.length ? files.map((f) => <a key={f.path} className="res" style={{ marginBottom: 6 }} href={previewUrl(squadId, f.path)} target="_blank" rel="noreferrer">
        <Icon name="file" size={13} /><span className="mono">{f.path}</span><span className="t">{(f.bytes / 1024).toFixed(1)} KB</span></a>) : <div className="hint">The workspace is empty.</div>}
    </Modal>}
  </>;
}

function SquadChat({ squadId, events }: { squadId: string; events: any[] }) {
  const name = useNames();
  const { agentMap } = useStore();
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const inbox = useMemo(() => {
    const m = new Map<string, InboxItem>();
    for (const e of events) {
      if (e.type === "inbox.created") m.set(e.data.item.id, e.data.item);
      if (e.type === "inbox.resolved" && m.has(e.data.id)) m.set(e.data.id, { ...m.get(e.data.id)!, status: e.data.decision });
    }
    return m;
  }, [events]);
  const msgs = events.filter((e) => e.type === "post" || e.type === "resource.shared" || (e.type === "inbox.created" && e.data.item.kind !== "mention"));
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: "smooth" }); }, [msgs.length]);
  return <div className="chat">
    <div className="hd">#squad-chat <span className="muted" style={{ fontWeight: 500, fontSize: "calc(12px * var(--fs, 1))" }}>agents talking · you can jump in</span></div>
    <div className="msgs" ref={box}>
      {msgs.map((e) => {
        if (e.type === "inbox.created") {
          const it = inbox.get(e.data.item.id)!;
          return <div key={e.id} className="sys">{name(it.agent)} needs you · {it.title}{it.status === "pending" && <div style={{ textAlign: "left", marginTop: 4 }}><InboxActions item={it} /></div>}</div>;
        }
        const me = e.actor === "you";
        return <div key={e.id} className={`msg ${me ? "me" : ""}`}>
          <Avatar id={e.actor} size="sm" />
          <div style={{ minWidth: 0, maxWidth: "85%" }}>
            {!me && <div className="who">{name(e.actor)}{agentMap[e.actor] ? ` · ${agentMap[e.actor].role}` : ""}</div>}
            <div className="bub">{e.type === "resource.shared" ? <>Shared <span className="mono">{e.data.path}</span>{(e.data.to ?? []).length ? <> → {e.data.to.map((t: string) => <span key={t} className="tag">@{name(t)} </span>)}</> : null}
              {e.data.note && <div><Rich text={e.data.note} /></div>}
              {/\.(svg|png|jpe?g|gif|webp)$/i.test(e.data.path) && <img src={previewUrl(squadId, e.data.path)} alt="" onError={(ev) => { ev.currentTarget.style.display = "none"; }} />}</> : <Rich text={e.data.text} />}</div>
          </div>
        </div>;
      })}
      {!msgs.length && <div className="sys">No messages yet.</div>}
    </div>
    <form onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; post("/api/posts", { squadId, text: text.trim() }); setText(""); }}>
      <input className="in" placeholder="Message the squad… type @ to tag an agent" value={text} onChange={(e) => setText(e.target.value)} />
    </form>
  </div>;
}

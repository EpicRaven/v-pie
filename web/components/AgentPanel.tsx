"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useLanes } from "@/components/Graph";
import { AgentControls } from "@/components/AgentControls";
import { ago, Avatar, Bar, Icon, modelLabel, StatusChip, useNames } from "@/components/ui";
import { post, previewUrl, type VEvent } from "@/lib/api";
import { useSquad } from "@/lib/live";
import { feeling, MOODS } from "@/lib/mood";
import { useStore } from "@/lib/store";

const SYSTEM_ROLE: Record<string, string> = { hook: "Runs shell commands, tests and git", plug: "Handles connections", ledger: "Watches spend", scout: "Recommends skills", recall: "Briefs agents from memory" };

/** One line for an event in an agent's timeline, or null to skip it. */
function line(e: VEvent, name: (id: string) => string): { icon: string; text: string; tone?: string } | null {
  const d = e.data ?? {};
  switch (e.type) {
    case "agent.started": return { icon: "play", text: "Started working" };
    case "agent.finished": return { icon: "check", text: "Finished a turn" };
    case "post": return { icon: "feed", text: `Posted: ${String(d.text ?? "").slice(0, 160)}` };
    case "agent.note": return { icon: "feed", text: String(d.text ?? "").slice(0, 160) };
    case "tool.call": if (["update_task", "share_resource", "write_file", "post_message", "use_skill"].includes(d.name)) return null; return { icon: "build", text: d.name === "run_command" ? `Ran ${d.input?.command ?? ""}` : d.name === "write_file" ? `Writing ${d.input?.path ?? ""}` : `Used ${String(d.name).replace(/_/g, " ")}` };
    case "file.written": return { icon: "attach", text: `Wrote ${d.path}` };
    case "resource.shared": return { icon: "arrow", text: `Shared ${d.path} with ${(d.to ?? []).map(name).join(", ") || "everyone"}` };
    case "tool.finished": return { icon: "check", text: `${d.cached ? "Cache hit · " : ""}${d.command}${typeof d.code === "number" && d.code !== 0 ? ` (exit ${d.code})` : ""}`, tone: d.code ? "err" : undefined };
    case "task.updated": return d.task ? { icon: d.task.status === "failed" ? "x" : "check", text: `${d.task.title} → ${d.task.status}${d.note ? ` · ${d.note}` : ""}`, tone: d.task.status === "failed" ? "err" : d.task.status === "done" ? "ok" : undefined } : null;
    case "skill.used": return { icon: "skills", text: `Loaded skill ${d.name}` };
    case "recall.briefed": return { icon: "memory", text: `Briefed ${name(d.to)} with ${d.count} notes` };
    case "agent.error": return { icon: "x", text: String(d.message ?? d.error ?? "error").slice(0, 200), tone: "err" };
    case "agent.waiting": return { icon: "pause", text: String(d.reason ?? "Waiting"), tone: "warn" };
    case "reaction": return { icon: "feed", text: `Reacted ${d.emoji}` };
    case "tool.blocked": return { icon: "governance", text: `Blocked: ${d.command ?? d.name ?? ""}`, tone: "warn" };
    default: return null;
  }
}

export function AgentPanel() {
  const { agentPanel: id, openAgent, squadId, agentMap, look } = useStore();
  useEffect(() => {
    if (!id) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") openAgent(null); };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [id, openAgent]);
  if (!id) return null;
  return <div className="drawer-bg" onClick={() => openAgent(null)}>
    <aside className="drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Agent details">
      <Body id={id} squadId={squadId} agent={agentMap[id]} persona={look.personas[id]} close={() => openAgent(null)} />
    </aside>
  </div>;
}

function Body({ id, squadId, agent, persona, close }: { id: string; squadId: string | null; agent: ReturnType<typeof useStore>["agentMap"][string] | undefined; persona: ReturnType<typeof useStore>["look"]["personas"][string] | undefined; close: () => void }) {
  const { toast, squad } = useStore();
  const name = useNames();
  const { events, tasks } = useSquad(squadId);
  const lane = useLanes(tasks, events).find((l) => l.id === id);
  const [tab, setTab] = useState<"activity" | "tasks" | "files">("activity");
  const [msg, setMsg] = useState("");
  const mine = useMemo(() => events.filter((e) => e.actor === id), [events, id]);
  const timeline = useMemo(() => mine.map((e) => ({ e, l: line(e, name) })).filter((x) => x.l).reverse().slice(0, 200), [mine, name]);
  const files = useMemo(() => { const m = new Map<string, number>(); for (const e of mine) if (e.type === "file.written" && e.data?.path) m.set(e.data.path, e.ts); return [...m].sort((a, b) => b[1] - a[1]); }, [mine]);
  const myTasks = tasks.filter((t) => t.agent === id && t.parentId);
  const state = lane?.state ?? "idle";
  const feel = feeling(state, persona);
  const mood = MOODS.find((m) => m.id === persona?.mood);

  const send = async () => {
    const t = msg.trim(); if (!t || !squadId) return;
    await post("/api/posts", { squadId, text: `@${id} ${t}` }).then(() => { setMsg(""); toast(`Sent to ${name(id)}`); }).catch((e) => toast(e.message));
  };
  const retry = async (tid: string) => { await post(`/api/tasks/${tid}/retry`, {}).then(() => toast("Retrying")).catch((e) => toast(e.message)); };

  return <>
    <div className="dr-head">
      <div className="dr-av"><Avatar id={id} size="lg" live={state === "working"} wait={state === "waiting"} />{feel && <span className="mood-bubble lg" key={feel}>{feel}</span>}</div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="row" style={{ gap: 8 }}><h2 style={{ margin: 0, fontSize: "calc(18px * var(--fs, 1))" }}>{name(id)}</h2><span className={`chip st-${state}`}>{state}</span></div>
        <div className="muted" style={{ fontSize: "calc(12.5px * var(--fs, 1))" }}>{agent?.role ?? SYSTEM_ROLE[id] ?? "Agent"}</div>
        <div className="hint" style={{ marginTop: 4 }}>{agent?.kind === "llm" ? <>{modelLabel(agent.model)} · effort {agent.effort}</> : "Deterministic system agent"}{mood && mood.id !== "neutral" ? ` · ${mood.emoji} ${mood.name}` : ""}</div>
      </div>
      <button className="btn sm ghost" onClick={close} aria-label="Close"><Icon name="x" size={15} /></button>
    </div>
    {lane && <div className="dr-now">
      <div className="row" style={{ justifyContent: "space-between", fontSize: "calc(12.5px * var(--fs, 1))" }}><span className="muted">Now</span><b>{Math.round(lane.progress)}%</b></div>
      <div className={state === "working" ? "bar-run" : ""}><Bar value={lane.progress} tone={state === "waiting" ? "coral" : state === "done" ? "green" : ""} /></div>
      <div style={{ fontSize: "calc(13px * var(--fs, 1))", marginTop: 6 }}>{lane.activity || "—"}{state === "working" && <span className="dots"><i /><i /><i /></span>}</div>
    </div>}

    {agent?.kind === "llm" && squadId && <div className="dr-msg">
      <input className="in" placeholder={`Message ${name(id)}…`} value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
      <button className="btn pri sm" disabled={!msg.trim()} onClick={send}>Send</button>
    </div>}

    {lane && (state === "working" || state === "waiting" || state === "paused") && squadId && <div className="dr-ctl">
      <span className="muted">{state === "paused" ? `${name(id)} is paused` : `${name(id)} is ${state === "waiting" ? "waiting on you" : "working"}`}</span>
      <AgentControls squadId={squadId} lane={lane} name={name(id)} />
    </div>}
    <div className="dr-acts">
      {myTasks.filter((t) => t.status === "failed" || t.status === "blocked").map((t) => <button key={t.id} className="btn sm" onClick={() => retry(t.id)}><Icon name="play" size={12} />Retry “{t.title.slice(0, 28)}{t.title.length > 28 ? "…" : ""}”</button>)}
      {squadId && squad && squad.status !== "stopped" && (squad.status !== "done" || squad.paused) && <button className="btn sm" onClick={() => post(`/api/squads/${squadId}/pause`, { paused: !squad.paused })}><Icon name={squad.paused ? "play" : "pause"} size={12} />{squad.paused ? "Resume squad" : "Pause squad"}</button>}
      <Link className="btn sm" href={`/profile/?agent=${id}#portraits`} onClick={close}><Icon name="edit" size={12} />Portrait & personality</Link>
      {agent?.kind === "llm" && <Link className="btn sm" href="/agents/" onClick={close}><Icon name="agents" size={12} />Agent settings</Link>}
      {agent?.kind === "llm" && <Link className="btn sm" href="/settings/" onClick={close}><Icon name="keys" size={12} />Change model</Link>}
      <Link className="btn sm" href="/runs/" onClick={close}><Icon name="runs" size={12} />Trace</Link>
    </div>

    <div className="tabs" style={{ padding: "0 18px" }}>
      <button className={tab === "activity" ? "on" : ""} onClick={() => setTab("activity")}>Activity · {timeline.length}</button>
      <button className={tab === "tasks" ? "on" : ""} onClick={() => setTab("tasks")}>Tasks · {myTasks.length}</button>
      <button className={tab === "files" ? "on" : ""} onClick={() => setTab("files")}>Files · {files.length}</button>
    </div>
    <div className="dr-body">
      {tab === "activity" && (timeline.length ? <ol className="tl">{timeline.map(({ e, l }) => <li key={e.id} className={l!.tone ?? ""}>
        <span className="tl-ic"><Icon name={l!.icon} size={12} /></span><span className="tl-tx">{l!.text}</span><span className="tl-t">{ago(e.ts)}</span></li>)}</ol>
        : <div className="hint">Nothing from {name(id)} in this squad yet.</div>)}
      {tab === "tasks" && (myTasks.length ? myTasks.map((t) => <div key={t.id} className="dr-task">
        <div className="row" style={{ justifyContent: "space-between", gap: 8 }}><b>{t.title}</b><StatusChip status={t.status} /></div>
        <div className="muted" style={{ fontSize: "calc(12px * var(--fs, 1))", margin: "3px 0 6px" }}>{t.detail.slice(0, 220)}</div>
        <Bar value={t.progress} tone={t.status === "done" ? "green" : t.status === "failed" ? "coral" : ""} />
        {(t.status === "failed" || t.status === "blocked") && <button className="btn sm" style={{ marginTop: 8 }} onClick={() => retry(t.id)}>Retry</button>}
      </div>) : <div className="hint">No tasks assigned in this squad.</div>)}
      {tab === "files" && (files.length && squadId ? <div className="col" style={{ gap: 4 }}>{files.map(([p, ts]) => <a key={p} className="dr-file" href={previewUrl(squadId, p)} target="_blank" rel="noreferrer">
        <Icon name="attach" size={13} /><span className="mono">{p}</span><span className="tl-t">{ago(ts)}</span></a>)}
        <Link className="btn sm ghost" href="/artifacts/" onClick={close} style={{ alignSelf: "flex-start", marginTop: 6 }}>All artifacts for this task <Icon name="arrow" size={12} /></Link></div>
        : <div className="hint">{name(id)} hasn't written files here.</div>)}
    </div>
  </>;
}

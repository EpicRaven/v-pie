"use client";
import { useId, useMemo } from "react";
import type { Task, VEvent } from "@/lib/api";
import { feeling } from "@/lib/mood";
import { Portrait } from "@/lib/pfp";
import { useStore } from "@/lib/store";
import { colorOf, useNames, useTraits } from "./ui";

export type AgentState = "working" | "waiting" | "done" | "idle" | "failed" | "stopped" | "paused";
export interface Lane { id: string; state: AgentState; progress: number; tasks: Task[]; activity: string; lastTs: number }

const SYSTEM = ["hook", "plug", "ledger", "scout", "recall"];

/** Derive each agent's lane from tasks + the event stream. This is what drives the animation. */
export function useLanes(tasks: Task[], events: VEvent[], now = Date.now()): Lane[] {
  return useMemo(() => {
    const subs = tasks.filter((t) => t.parentId);
    const root = tasks.find((t) => !t.parentId);
    const ids = new Set<string>(["atlas", ...subs.map((t) => t.agent)]);
    const last = new Map<string, VEvent>(), running = new Map<string, number>();
    for (const e of events) {
      if (e.type === "agent.started") running.set(e.actor, (running.get(e.actor) ?? 0) + 1);
      if (e.type === "agent.finished") running.set(e.actor, Math.max(0, (running.get(e.actor) ?? 0) - 1));
      if (["post", "tool.call", "file.written", "resource.shared", "tool.finished", "task.updated", "skill.used", "recall.briefed"].includes(e.type)) last.set(e.actor, e);
      if (SYSTEM.includes(e.actor)) ids.add(e.actor);
    }
    const hookBusy = (() => { let open = 0; for (const e of events) { if (e.type === "tool.started") open++; if (e.type === "tool.finished") open = Math.max(0, open - 1); } return open > 0; })();
    const pendingPlug = events.filter((e) => e.type === "inbox.created" && e.data.item?.kind === "connection").map((e) => e.data.item.id)
      .filter((id) => !events.some((e) => e.type === "inbox.resolved" && e.data.id === id));
    const describe = (e?: VEvent) => {
      if (!e) return "";
      const d = e.data;
      switch (e.type) {
        case "tool.call": return d.name === "run_command" ? `running ${d.input?.command ?? ""}` : d.name === "write_file" ? `writing ${d.input?.path}` : d.name.replace(/_/g, " ");
        case "file.written": return `wrote ${d.path}`;
        case "resource.shared": return `shared ${d.path}`;
        case "tool.finished": return `${d.cached ? "cache hit · " : ""}${d.command}`;
        case "post": return String(d.text).replace(/@(\w+)/g, "$1").slice(0, 80);
        case "skill.used": return `using skill ${d.name}`;
        case "recall.briefed": return `briefed ${d.to} with ${d.count} notes`;
        case "task.updated": return d.note ?? (d.task?.status === "done" ? "done" : d.task?.title ?? "");
        default: return "";
      }
    };
    // Stopped by you (and not restarted since): anything unfinished shows as stopped.
    let stopped = false, squadPaused = false;
    const agentPaused = new Set<string>(), agentStopped = new Set<string>();
    for (const e of events) {
      if (e.type === "squad.stopped") stopped = true; if (e.type === "squad.restarted") stopped = false;
      if (e.type === "squad.paused") squadPaused = true; if (e.type === "squad.resumed") squadPaused = false;
      if (e.type === "agent.paused") agentPaused.add(e.actor); if (e.type === "agent.resumed") agentPaused.delete(e.actor);
      if (e.type === "agent.stopped" && e.data?.reason === "stopped by you") { agentStopped.add(e.actor); agentPaused.delete(e.actor); }
      if (e.type === "agent.started") agentStopped.delete(e.actor);
    }
    return [...ids].map((id): Lane => {
      const mine = id === "atlas" ? (root ? [root] : []) : subs.filter((t) => t.agent === id);
      const busy = (running.get(id) ?? 0) > 0;
      let state: AgentState = "idle";
      if (id === "hook") state = hookBusy ? "working" : events.some((e) => e.actor === "hook") ? "done" : "idle";
      else if (id === "plug") state = pendingPlug.length ? "waiting" : events.some((e) => e.actor === "plug") ? "done" : "idle";
      else if (id === "ledger" || id === "scout" || id === "recall") state = events.some((e) => e.actor === id) ? "done" : "idle";
      else if (mine.some((t) => t.status === "blocked")) state = "waiting";
      else if (busy || mine.some((t) => t.status === "in_progress")) state = "working";
      else if (mine.length && mine.every((t) => t.status === "done")) state = "done";
      else if (mine.some((t) => t.status === "failed")) state = "failed";
      if (agentStopped.has(id) && !busy && state !== "done") state = "stopped";
      if ((agentPaused.has(id) || squadPaused) && (state === "working" || state === "waiting" || busy)) state = "paused";
      if (stopped && state !== "done" && state !== "idle") state = "stopped";
      if (stopped && id === "atlas") state = "stopped";
      const progress = id === "atlas" ? (root?.progress ?? 0) : mine.length ? mine.reduce((s, t) => s + t.progress, 0) / mine.length : state === "done" ? 100 : 0;
      const l = last.get(id);
      const activity = state === "stopped" ? "stopped by you" : state === "paused" ? "paused · finishes this step, then waits" : state === "waiting" ? (id === "plug" ? "waiting on you · connection" : "waiting on you") : describe(l) || (mine[0]?.title ?? (SYSTEM.includes(id) ? "standing by" : ""));
      return { id, state, progress, tasks: mine, activity, lastTs: l?.ts ?? 0 };
    }).sort((a, b) => (a.id === "atlas" ? -1 : b.id === "atlas" ? 1 : (SYSTEM.includes(a.id) ? 1 : 0) - (SYSTEM.includes(b.id) ? 1 : 0)));
  }, [tasks, events, now]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Recent agent→agent handoffs (shared files, tags) for extra animated links. */
export function useHandoffs(events: VEvent[], windowMs = 90_000) {
  return useMemo(() => {
    const cutoff = Date.now() - windowMs, out = new Map<string, { from: string; to: string; label: string; ts: number }>();
    for (const e of events) {
      if (e.ts < cutoff) continue;
      const targets: string[] = e.type === "resource.shared" ? e.data.to ?? [] : e.type === "post" ? (e.data.mentions ?? []).filter((m: string) => m !== "you") : [];
      for (const to of targets) if (to !== e.actor && e.actor !== "you") out.set(`${e.actor}>${to}`, { from: e.actor, to, ts: e.ts, label: e.type === "resource.shared" ? `shared ${e.data.path}` : "tagged" });
    }
    return [...out.values()];
  }, [events, windowMs]);
}

const STROKE: Record<AgentState, string> = { working: "#4F46E5", waiting: "#C2410C", done: "#16A34A", idle: "#A1A1AA", failed: "#DC2626", stopped: "#71717A", paused: "#B45309" };

export interface Pos { x: number; y: number }
export function layout(lanes: Lane[], kind: "ring" | "tree", W: number, H: number): Record<string, Pos> {
  const pos: Record<string, Pos> = {};
  const others = lanes.filter((l) => l.id !== "atlas");
  if (kind === "ring") {
    pos.atlas = { x: W / 2, y: H / 2 };
    const rx = W / 2 - 52, ry = H / 2 - 46;
    others.forEach((l, i) => {
      const a = -Math.PI / 2 + (i + 0.5) * (2 * Math.PI / Math.max(others.length, 1)) - Math.PI / Math.max(others.length, 1) * .5;
      pos[l.id] = { x: W / 2 + rx * Math.cos(a), y: H / 2 + ry * Math.sin(a) };
    });
  } else {
    pos.atlas = { x: W / 2, y: 80 };
    const builders = others.filter((l) => !SYSTEM.includes(l.id)), sys = others.filter((l) => SYSTEM.includes(l.id));
    const row = (items: Lane[], y: number, stagger = 0) => items.forEach((l, i) => {
      const step = W / (items.length + 1);
      pos[l.id] = { x: step * (i + 1), y: y + (stagger && i % 2 ? stagger : 0) };
    });
    row(builders, 250);
    row(sys, 520);
  }
  return pos;
}

export function Graph({ lanes, handoffs = [], kind = "ring", width = 420, height = 320, node = 26, onPick }: {
  lanes: Lane[]; handoffs?: { from: string; to: string }[]; kind?: "ring" | "tree"; width?: number; height?: number; node?: number; onPick?: (id: string) => void;
}) {
  const uid = useId().replace(/:/g, "");
  const name = useNames();
  const traitsOf = useTraits();
  const { look, openAgent } = useStore();
  const pick = onPick ?? openAgent;
  const anyWorking = lanes.some((l) => l.state === "working");
  const pos = layout(lanes, kind, width, height);
  const curve = (a: Pos, b: Pos, bend = 0.18) => {
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, dx = b.x - a.x, dy = b.y - a.y;
    return `M${a.x},${a.y} Q${mx - dy * bend},${my + dx * bend} ${b.x},${b.y}`;
  };
  const A = pos.atlas;
  return <svg viewBox={`0 0 ${width} ${height}`} width="100%" className={kind === "ring" ? "graph" : ""} style={kind === "tree" ? { position: "absolute", inset: 0, width, height } : undefined}>
    {/* spokes: Atlas → every agent */}
    {A && lanes.filter((l) => l.id !== "atlas" && pos[l.id]).map((l) => {
      const d = curve(A, pos[l.id]), c = STROKE[l.state], id = `${uid}-${l.id}`;
      const moving = l.state === "working" || l.state === "waiting", failed = l.state === "failed";
      return <g key={l.id}>
        <path id={id} d={d} fill="none" stroke={c} strokeOpacity={.1} strokeWidth={3} pathLength={1} className="spoke-in" />
        <path d={d} fill="none" stroke={c} strokeOpacity={l.state === "idle" ? .45 : failed ? .45 : .9} strokeWidth={moving ? 2.2 : 1.6}
          className={moving ? `flowing ${l.state === "waiting" ? "slow" : ""}` : ""} strokeDasharray={l.state === "idle" || failed ? "3 6" : moving ? undefined : "none"} />
        {moving && <circle r={4.5} fill={c}><animateMotion dur={l.state === "waiting" ? "3.4s" : "2.1s"} repeatCount="indefinite"><mpath href={`#${id}`} /></animateMotion></circle>}
      </g>;
    })}
    {/* handoffs: agent → agent */}
    {handoffs.filter((h) => pos[h.from] && pos[h.to]).map((h) => {
      const id = `${uid}-h-${h.from}-${h.to}`, d = curve(pos[h.from], pos[h.to], -0.22);
      return <g key={id}>
        <path id={id} d={d} fill="none" stroke="#818CF8" strokeOpacity={.55} strokeWidth={1.4} strokeDasharray="2 5" />
        <circle r={3.2} fill="#6366F1"><animateMotion dur="1.6s" repeatCount="indefinite"><mpath href={`#${id}`} /></animateMotion></circle>
      </g>;
    })}
    {/* nodes */}
    {lanes.filter((l) => pos[l.id]).map((l, i) => {
      const p = pos[l.id], r = l.id === "atlas" ? node * 1.25 : node, c = STROKE[l.state];
      const atlas = l.id === "atlas", t = traitsOf(l.id), feel = feeling(l.state, look.personas[l.id]);
      const working = l.state === "working" || (atlas && anyWorking);
      return <g key={l.id} className={`gnode st-${l.state} ${working ? "is-working" : ""}`} style={{ animationDelay: `${i * 60}ms` }}
        onClick={() => pick(l.id)} role="button" tabIndex={0} aria-label={`${name(l.id)}: ${l.state}`} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && pick(l.id)}>
        <title>{`${name(l.id)} · ${l.state}${l.activity ? ` · ${l.activity}` : ""}\nClick for activity and options`}</title>
        {(l.state === "working" || l.state === "waiting") && <circle cx={p.x} cy={p.y} r={r + 9} fill={c} className="halo" />}
        {working && <circle cx={p.x} cy={p.y} r={r + 5} fill="none" stroke={c} strokeWidth={2} strokeDasharray="10 7" strokeLinecap="round" className="orbit" />}
        <circle cx={p.x} cy={p.y} r={r} style={{ fill: atlas && !t ? colorOf("atlas") : "var(--card)" }} stroke={l.state === "idle" ? "var(--line)" : c} strokeWidth={atlas ? 2.5 : 2} className="gnode-ring" />
        {t ? <foreignObject x={p.x - r + 2} y={p.y - r + 2} width={2 * r - 4} height={2 * r - 4} className={l.state === "idle" || l.state === "failed" || l.state === "stopped" ? "gnode-dim" : ""}>
            <div className="gnode-pfp"><Portrait traits={t} initial={name(l.id).charAt(0)} /></div></foreignObject>
          : <text x={p.x} y={p.y + (atlas ? 6.5 : 5)} textAnchor="middle" fontSize={atlas ? 18 : 14} fontWeight={650} fill={atlas ? "#fff" : l.state === "idle" ? "#A1A1AA" : colorOf(l.id)}
          fontFamily="var(--font)">{name(l.id).charAt(0)}</text>}
        {l.state === "working" && <g className="think" transform={`translate(${p.x},${p.y - r - 10})`}><circle cx={-7} r={2.4} /><circle r={2.4} /><circle cx={7} r={2.4} /></g>}
        {l.state === "done" && !atlas && <circle key={`burst-${l.id}`} cx={p.x} cy={p.y} r={r} fill="none" stroke="#16A34A" strokeWidth={2} className="burst" />}
        {l.state === "done" && !atlas && <g transform={`translate(${p.x + r * .72},${p.y - r * .72})`}><g className="pop"><circle r={7} fill="#16A34A" /><path d="M-3 0 -1 2 3 -2" stroke="#fff" strokeWidth={1.8} fill="none" className="tick" /></g></g>}
        {l.state === "failed" && <g transform={`translate(${p.x + r * .72},${p.y - r * .72})`}><g className="pop shake"><circle r={7.5} fill="#DC2626" /><text y={3.6} textAnchor="middle" fontSize={11} fontWeight={800} fill="#fff">!</text></g></g>}
        {l.state === "stopped" && <g transform={`translate(${p.x + r * .72},${p.y - r * .72})`}><g className="pop"><circle r={7.5} fill="#52525B" /><rect x={-2.6} y={-2.6} width={5.2} height={5.2} rx={1} fill="#fff" /></g></g>}
        {l.state === "paused" && <g transform={`translate(${p.x + r * .72},${p.y - r * .72})`}><g className="pop"><circle r={7.5} fill="#B45309" /><rect x={-3} y={-3} width={2.2} height={6} rx={.6} fill="#fff" /><rect x={.8} y={-3} width={2.2} height={6} rx={.6} fill="#fff" /></g></g>}
        {l.state === "stopped" && <circle cx={p.x} cy={p.y} r={r + 4} fill="none" stroke="#71717A" strokeWidth={2} className="powerdown" />}
        {l.state === "waiting" && <g transform={`translate(${p.x + r * .72},${p.y - r * .72})`}><g className="pop"><circle r={7.5} fill="#EA580C" /><text y={3.6} textAnchor="middle" fontSize={10} fontWeight={800} fill="#fff">?</text></g></g>}
        {feel && <g transform={`translate(${p.x - r * .78},${p.y - r * .78})`}><g className="pop"><circle r={11.5} style={{ fill: "var(--card)", stroke: "var(--line)" }} /><text y={4.8} textAnchor="middle" fontSize={13.5}>{feel}</text></g></g>}
        <text x={p.x} y={p.y + r + (working || l.state === "waiting" ? 24 : 17)} textAnchor="middle" fontSize={12} fontWeight={600} style={{ fill: "var(--ink)" }} fontFamily="var(--font)" className="gnode-label">{name(l.id)}</text>
      </g>;
    })}
  </svg>;
}

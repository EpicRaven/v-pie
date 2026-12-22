import { getAgent, llmAgents } from "./agents.js";
import fs from "node:fs";
import path from "node:path";
import { bus, deletedSquads, emit } from "./bus.js";
import { audit } from "./settings.js";
import { grantMachines, machinesFor, machinesLine } from "./machines.js";
import { config } from "./config.js";
import { db, uid } from "./db.js";
import { snapshot } from "./checkpoints.js";
import { createItem, resolveItem } from "./inbox.js";
import { busyIn, clearPaused, deliver, haltAgent, runJob, setAgentPaused } from "./loop.js";
import { brief } from "./recall.js";
import { limits } from "./cost.js";
import { createTask, getTask, rollup, updateTask } from "./tasks.js";
import type { Job, Task } from "./types.js";

// ---- tiny in-process job queue (swap for BullMQ / Temporal in production) ----
const queue: Job[] = [];
let active = 0;
function enqueue(job: Omit<Job, "id">) {
  queue.push({ ...job, id: uid("job") });
  emit(job.squadId, "job.queued", job.agentId, { taskId: job.taskId, kind: job.kind });
  pump();
}
function pump() {
  while (active < limits().maxParallel && queue.length) {
    const job = queue.shift()!;
    active++;
    runJob(job).finally(() => { active--; afterJob(job); pump(); });
  }
}
export const queueStats = () => ({ active, queued: queue.length });

export const squadKind = (squadId: string): string => (db.prepare("SELECT kind FROM squads WHERE id = ?").get(squadId) as any)?.kind ?? "task";

function createSquad(text: string, title: string | undefined, kind: string, origin: string | null, by: string) {
  const squadId = uid("sq");
  const first = text.split(/[.\n]/)[0].trim();
  const t = title ?? (first.length <= 64 ? first : first.slice(0, 64).replace(/\s+\S*$/, "") + "…");
  db.prepare("INSERT INTO squads (id, title, brief, status, created_at, kind, origin) VALUES (?,?,?,?,?,?,?)").run(squadId, t, text, "running", Date.now(), kind, origin);
  emit(squadId, "squad.created", by, { title: t, brief: text, kind, origin });
  return { squadId, title: t };
}

const rosterLine = () => llmAgents().filter((a) => a.id !== "atlas")
  .map((a) => `${a.id}: ${a.role}${a.tasks?.length ? ` (claims: ${a.tasks.join(", ")})` : ""}`).join("; ");

/** User (or an automation) drops a task → a new squad run → Atlas plans it. */
const machinesNote = (squadId: string) => { const ms = machinesFor(squadId); return ms.length ? `\n\nRemote machines this squad may use (remote_exec / remote_read_file): ${machinesLine(ms)}.` : ""; };

export function dropTask(text: string, title?: string, opts: { origin?: string; by?: string; machines?: string[] } = {}): string {
  const { squadId, title: t } = createSquad(text, title, "task", opts.origin ?? null, opts.by ?? "you");
  if (opts.machines?.length) grantMachines(squadId, opts.machines); // before Atlas's first turn
  emit(squadId, "post", opts.by ?? "you", { text, mentions: ["atlas"] });
  createTask({ squadId, parentId: null, title: t, detail: text, agent: "atlas", stage: "plan" });
  enqueue({ squadId, agentId: "atlas", taskId: null, kind: "plan",
    prompt: `TASK: ${text}\n\nBreak this into subtasks with create_subtasks. Available agents: ${rosterLine()}. Then post one short message summarising the plan.` });
  return squadId;
}

/** Eval run: one agent, one task, no human and no chatter. Atlas evals test planning only. */
export function runAgentTask(agentId: string, title: string, brief: string, origin: string): string {
  const { squadId } = createSquad(brief, `Eval · ${title}`, "eval", origin, "evals");
  const root = createTask({ squadId, parentId: null, title, detail: brief, agent: "atlas", stage: "plan" });
  if (agentId === "atlas") {
    enqueue({ squadId, agentId: "atlas", taskId: null, kind: "plan", eval: true,
      prompt: `TASK: ${brief}\n\nBreak this into subtasks with create_subtasks. Available agents: ${rosterLine()}. Then post one short message summarising the plan.` });
  } else {
    const t = createTask({ squadId, parentId: root.id, title, detail: brief, agent: agentId, stage: agentId === "sentinel" ? "verify" : "build" });
    startWork(t, true);
  }
  return squadId;
}

/** Delete a squad: queued jobs are dropped, running agents stop at their next step, and its feed, tasks, inbox,
 *  files, review comments, checkpoints and workspace are removed. Spend stays in the ledger (it was real money). */
export function deleteSquad(squadId: string) {
  const sq = db.prepare("SELECT id, title FROM squads WHERE id = ?").get(squadId) as { id: string; title: string } | undefined;
  if (!sq) return null;
  deletedSquads.add(squadId);
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].squadId === squadId) queue.splice(i, 1);
  const cpIds = (db.prepare("SELECT id FROM checkpoints WHERE squad_id = ?").all(squadId) as { id: string }[]).map((r) => r.id);
  db.exec("BEGIN");
  try {
    for (const t of ["events", "tasks", "inbox", "memory", "files", "review_comments", "checkpoints"])
      db.prepare(`DELETE FROM ${t} WHERE squad_id = ?`).run(squadId);
    db.prepare("DELETE FROM squads WHERE id = ?").run(squadId);
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); deletedSquads.delete(squadId); throw e; }
  // Files on disk: only ever inside V-Pie's own folders, and only this squad's.
  const safeRm = (root: string, dir: string) => {
    const r = path.resolve(root), d = path.resolve(dir);
    if (d.startsWith(r + path.sep) && d !== r) fs.rmSync(d, { recursive: true, force: true });
  };
  if (/^[\w-]+$/.test(squadId)) {
    safeRm(config.workspacesDir, path.join(config.workspacesDir, squadId));
    const cps = path.join(path.dirname(config.workspacesDir), "checkpoints");
    for (const id of cpIds) if (/^[\w-]+$/.test(id)) safeRm(cps, path.join(cps, id));
  }
  audit("squad.deleted", "you", { id: squadId, title: sq.title });
  bus.emit("event", { id: 0, ts: Date.now(), squadId: "_system", type: "squad.deleted", actor: "you", data: { id: squadId } });
  return sq;
}

const isStopped = (squadId: string) => (db.prepare("SELECT status FROM squads WHERE id = ?").get(squadId) as any)?.status === "stopped";

/** Stop: queued work is dropped, running agents end after their current step, open tasks are marked
 *  stopped (failed, with a note) and pending approvals are dismissed. The feed, files and spend stay. */
export function stopSquad(squadId: string) {
  const sq = db.prepare("SELECT id, title, status FROM squads WHERE id = ?").get(squadId) as { id: string; title: string; status: string } | undefined;
  if (!sq) return null;
  if (sq.status === "stopped") return sq;
  if (sq.status === "done") {
    // A finished squad you messaged again: stop whoever is answering, keep it "done".
    const agents = [...new Set([...busyIn(squadId), ...queue.filter((j) => j.squadId === squadId).map((j) => j.agentId)])];
    for (const a of agents) stopAgent(squadId, a);
    clearPaused(squadId);
    return { ...sq, stoppedAgents: agents.length };
  }
  clearPaused(squadId);
  let dropped = 0;
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].squadId === squadId) { queue.splice(i, 1); dropped++; }
  db.prepare("UPDATE squads SET status = 'stopped', paused = 0 WHERE id = ?").run(squadId);
  const open = db.prepare("SELECT id FROM tasks WHERE squad_id = ? AND parent_id IS NOT NULL AND status IN ('queued','in_progress','blocked')").all(squadId) as { id: string }[];
  for (const t of open) updateTask(t.id, { status: "failed" }, "you", "stopped");
  for (const i of db.prepare("SELECT id FROM inbox WHERE squad_id = ? AND status = 'pending'").all(squadId) as { id: string }[]) resolveItem(i.id, { decision: "dismissed", response: "squad stopped" });
  const busy = [...new Set((db.prepare("SELECT agent FROM tasks WHERE squad_id = ?").all(squadId) as { agent: string }[]).map((r) => r.agent))];
  emit(squadId, "squad.stopped", "you", { tasks: open.length, dropped, agents: busy });
  audit("squad.stopped", "you", { id: squadId, title: sq.title });
  return { ...sq, status: "stopped" };
}

/** Restart a stopped squad: every task Stop interrupted runs again with the same agent. */
export function restartSquad(squadId: string) {
  if (!isStopped(squadId)) return null;
  db.prepare("UPDATE squads SET status = 'running' WHERE id = ?").run(squadId);
  emit(squadId, "squad.restarted", "you", {});
  const stopped = db.prepare("SELECT id, agent FROM tasks WHERE squad_id = ? AND parent_id IS NOT NULL AND status = 'failed'").all(squadId) as { id: string; agent: string }[];
  const builders = stopped.filter((t) => t.agent !== "sentinel");
  for (const t of builders.length ? builders : stopped) retryTask(t.id);
  if (!stopped.length) { // stopped while Atlas was still planning
    const root = db.prepare("SELECT detail FROM tasks WHERE squad_id = ? AND parent_id IS NULL").get(squadId) as any;
    enqueue({ squadId, agentId: "atlas", taskId: null, kind: "plan",
      prompt: `TASK: ${root?.detail ?? ""}\n\nBreak this into subtasks with create_subtasks. Available agents: ${rosterLine()}. Then post one short message summarising the plan.` });
  }
  return { ok: true, tasks: stopped.length };
}

/** Stop one agent: its queued work is dropped, its running job ends after the current step, its open tasks are
 *  marked stopped (Retry picks them up again) and anything it was waiting on you for is dismissed. The rest of the squad goes on. */
export function stopAgent(squadId: string, agentId: string) {
  let dropped = 0;
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].squadId === squadId && queue[i].agentId === agentId) { queue.splice(i, 1); dropped++; }
  const wasRunning = haltAgent(squadId, agentId);
  setAgentPaused(squadId, agentId, false);
  const open = db.prepare("SELECT id FROM tasks WHERE squad_id = ? AND agent = ? AND parent_id IS NOT NULL AND status IN ('queued','in_progress','blocked')").all(squadId, agentId) as { id: string }[];
  for (const t of open) updateTask(t.id, { status: "failed" }, "you", "stopped");
  for (const i of db.prepare("SELECT id FROM inbox WHERE squad_id = ? AND agent = ? AND status = 'pending'").all(squadId, agentId) as { id: string }[])
    resolveItem(i.id, { decision: "dismissed", response: "you stopped this agent" });
  if (!wasRunning && (dropped || open.length)) emit(squadId, "agent.stopped", agentId, { reason: "stopped by you" });
  audit("agent.stopped", "you", { squadId, agent: agentId, tasks: open.length, dropped });
  return { running: wasRunning, tasks: open.length, dropped };
}

export function setPaused(squadId: string, paused: boolean) {
  db.prepare("UPDATE squads SET paused = ? WHERE id = ?").run(paused ? 1 : 0, squadId);
  emit(squadId, paused ? "squad.paused" : "squad.resumed", "you", {});
}

export function onSubtasksCreated(squadId: string, subs: { title: string; detail: string; agent: string }[]): Task[] {
  const root = db.prepare("SELECT id FROM tasks WHERE squad_id = ? AND parent_id IS NULL").get(squadId) as any;
  const created = subs.map((s) => createTask({ squadId, parentId: root.id, title: s.title, detail: s.detail,
    agent: s.agent.toLowerCase(), stage: s.agent.toLowerCase() === "sentinel" ? "verify" : "build" }));
  emit(squadId, "plan.created", "atlas", { taskIds: created.map((t) => t.id) });
  if (squadKind(squadId) === "eval") return created; // planning eval: don't build
  snapshot(squadId, "Plan ready");
  // Builders start now; Sentinel starts when the builders are done.
  for (const t of created.filter((t) => t.agent !== "sentinel")) startWork(t);
  return created;
}

function startWork(t: Task, evalRun = false) {
  enqueue({ squadId: t.squadId, agentId: t.agent, taskId: t.id, kind: "work", eval: evalRun,
    prompt: `Your task (id ${t.id}): ${t.title}\nDetails: ${t.detail}\n\nDo the work in the shared workspace, keep the squad posted, and mark the task done with update_task when finished.` +
      (evalRun ? "" : brief(t.squadId, t.agent, t.id, `${t.title} ${t.detail}`) + machinesNote(t.squadId)) });
}

/** Run a failed (or stuck) task again with the same agent. */
export function retryTask(id: string): Task | null {
  const t = getTask(id);
  if (!t || !t.parentId || t.status === "done" || t.status === "in_progress") return null;
  if (deletedSquads.has(t.squadId)) return null;
  if (isStopped(t.squadId)) { db.prepare("UPDATE squads SET status = 'running' WHERE id = ?").run(t.squadId); emit(t.squadId, "squad.restarted", "you", {}); }
  const queued = queue.some((j) => j.taskId === id);
  if (queued) return t;
  const u = updateTask(id, { status: "queued", progress: 0 }, "you", "retry") ?? t;
  emit(t.squadId, "task.retried", "you", { taskId: id, agent: t.agent });
  startWork(u);
  return u;
}

const mentionJobs = new Map<string, number>();

/** Tagging is routing: @Agent wakes that agent (or reaches it mid-loop), @You goes to the Inbox. */
export function onMentions(squadId: string, from: string, text: string, mentions: string[], taskId: string | null) {
  for (const m of mentions) {
    if (m === from) continue;
    if (m === "you") {
      if (from !== "plug") createItem(squadId, "mention", from, text.slice(0, 120), { text, taskId });
      continue;
    }
    const a = getAgent(m);
    if (!a || a.kind !== "llm") continue;
    const line = `${getAgent(from)?.name ?? "You"}: ${text}`;
    if (deliver(squadId, a.id, line)) continue;
    // Not running: wake it with a short reply job, capped so agents can't chat forever.
    const used = mentionJobs.get(squadId) ?? 0;
    if (from !== "you" && used >= limits().maxMentionJobs) continue;
    mentionJobs.set(squadId, used + 1);
    enqueue({ squadId, agentId: a.id, taskId: null, kind: "mention",
      prompt: `You were tagged in the squad feed.\n${line}\n\nReply briefly with post_message if a reply is useful, otherwise do nothing.` + brief(squadId, a.id, null, text) });
  }
}

function finishSquad(squadId: string, rootId?: string) {
  db.prepare("UPDATE squads SET status = 'done' WHERE id = ?").run(squadId);
  if (rootId) updateTask(rootId, { status: "done" }, "atlas");
  emit(squadId, "squad.done", "atlas", {});
}

function afterJob(job: Job) {
  if (isStopped(job.squadId) || deletedSquads.has(job.squadId)) return;
  if (job.eval) {
    if (job.kind === "work" && job.taskId) {
      const t = getTask(job.taskId);
      if (t && t.status !== "done" && t.status !== "failed") updateTask(t.id, { status: "failed" }, "atlas", "ended early");
    }
    const root = db.prepare("SELECT id FROM tasks WHERE squad_id = ? AND parent_id IS NULL").get(job.squadId) as any;
    finishSquad(job.squadId, root?.id);
    return;
  }
  // A worker job that ended without finishing its task is marked failed so the run can't hang.
  if (job.kind === "work" && job.taskId) {
    const t = getTask(job.taskId);
    if (t && t.status !== "done" && t.status !== "failed") {
      emit(job.squadId, "post", "atlas", { text: `@${getAgent(t.agent)?.name} stopped before finishing “${t.title}”. Marking it for review.`, mentions: [] });
      updateTask(t.id, { status: "failed" }, "atlas", "ended early");
    }
  }
  const { subs, allDone, root } = rollup(job.squadId);
  if (!root || !subs.length) return;
  const builders = subs.filter((t) => t.agent !== "sentinel");
  const verify = subs.filter((t) => t.agent === "sentinel" && t.status === "queued");
  if (verify.length && builders.every((t) => t.status === "done" || t.status === "failed")) {
    verify.forEach((t) => startWork(t));
    return;
  }
  const status = (db.prepare("SELECT status FROM squads WHERE id = ?").get(job.squadId) as any)?.status;
  if (allDone && status === "running") {
    db.prepare("UPDATE squads SET status = 'wrapping' WHERE id = ?").run(job.squadId);
    enqueue({ squadId: job.squadId, agentId: "atlas", taskId: null, kind: "wrapup",
      prompt: `All subtasks are finished:\n${subs.map((t) => `- ${t.title} (${t.agent}): ${t.status}`).join("\n")}\n\nPost a short summary for @You and stop.` });
  } else if (status === "wrapping" && job.kind === "wrapup") {
    finishSquad(job.squadId, root.id);
  }
}

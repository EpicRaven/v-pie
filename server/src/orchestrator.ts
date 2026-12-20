import { getAgent, llmAgents } from "./agents.js";
import { emit } from "./bus.js";
import { config } from "./config.js";
import { db, uid } from "./db.js";
import { createItem } from "./inbox.js";
import { deliver, runJob } from "./loop.js";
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
  while (active < config.maxParallelAgents && queue.length) {
    const job = queue.shift()!;
    active++;
    runJob(job).finally(() => { active--; afterJob(job); pump(); });
  }
}
export const queueStats = () => ({ active, queued: queue.length });

/** User drops a task → a new squad run → Atlas plans it. */
export function dropTask(text: string, title?: string): string {
  const squadId = uid("sq");
  const first = text.split(/[.\n]/)[0].trim();
  const t = title ?? (first.length <= 64 ? first : first.slice(0, 64).replace(/\s+\S*$/, "") + "…");
  db.prepare("INSERT INTO squads (id, title, brief, status, created_at) VALUES (?,?,?,?,?)").run(squadId, t, text, "running", Date.now());
  emit(squadId, "squad.created", "you", { title: t, brief: text });
  emit(squadId, "post", "you", { text, mentions: ["atlas"] });
  createTask({ squadId, parentId: null, title: t, detail: text, agent: "atlas", stage: "plan" });
  const roster = llmAgents().filter((a) => a.id !== "atlas").map((a) => `${a.id}: ${a.role}`).join("; ");
  enqueue({ squadId, agentId: "atlas", taskId: null, kind: "plan",
    prompt: `TASK: ${text}\n\nBreak this into subtasks with create_subtasks. Available agents: ${roster}. Then post one short message summarising the plan.` });
  return squadId;
}

export function onSubtasksCreated(squadId: string, subs: { title: string; detail: string; agent: string }[]): Task[] {
  const root = db.prepare("SELECT id FROM tasks WHERE squad_id = ? AND parent_id IS NULL").get(squadId) as any;
  const created = subs.map((s) => createTask({ squadId, parentId: root.id, title: s.title, detail: s.detail,
    agent: s.agent.toLowerCase(), stage: s.agent.toLowerCase() === "sentinel" ? "verify" : "build" }));
  // Builders start now; Sentinel starts when the builders are done.
  for (const t of created.filter((t) => t.agent !== "sentinel")) startWork(t);
  return created;
}

function startWork(t: Task) {
  enqueue({ squadId: t.squadId, agentId: t.agent, taskId: t.id, kind: "work",
    prompt: `Your task (id ${t.id}): ${t.title}\nDetails: ${t.detail}\n\nDo the work in the shared workspace, keep the squad posted, and mark the task done with update_task when finished.` });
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
    if (from !== "you" && used >= config.maxMentionJobs) continue;
    mentionJobs.set(squadId, used + 1);
    enqueue({ squadId, agentId: a.id, taskId: null, kind: "mention",
      prompt: `You were tagged in the squad feed.\n${line}\n\nReply briefly with post_message if a reply is useful, otherwise do nothing.` });
  }
}

function afterJob(job: Job) {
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
    verify.forEach(startWork);
    return;
  }
  const status = (db.prepare("SELECT status FROM squads WHERE id = ?").get(job.squadId) as any)?.status;
  if (allDone && status === "running") {
    db.prepare("UPDATE squads SET status = 'wrapping' WHERE id = ?").run(job.squadId);
    enqueue({ squadId: job.squadId, agentId: "atlas", taskId: null, kind: "wrapup",
      prompt: `All subtasks are finished:\n${subs.map((t) => `- ${t.title} (${t.agent}): ${t.status}`).join("\n")}\n\nPost a short summary for @You and stop.` });
  } else if (status === "wrapping" && job.kind === "wrapup") {
    db.prepare("UPDATE squads SET status = 'done' WHERE id = ?").run(job.squadId);
    updateTask(root.id, { status: "done" }, "atlas");
    emit(job.squadId, "squad.done", "atlas", {});
  }
}

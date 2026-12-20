import { emit } from "./bus.js";
import { snapshot } from "./checkpoints.js";
import { db, uid } from "./db.js";
import type { Task } from "./types.js";

const row = (r: any): Task => ({ id: r.id, squadId: r.squad_id, parentId: r.parent_id, title: r.title, detail: r.detail,
  agent: r.agent, stage: r.stage, status: r.status, progress: r.progress, createdAt: r.created_at, updatedAt: r.updated_at });

export function createTask(t: Pick<Task, "squadId" | "parentId" | "title" | "detail" | "agent" | "stage">): Task {
  const now = Date.now();
  const task: Task = { id: uid("t"), status: "queued", progress: 0, createdAt: now, updatedAt: now, ...t };
  db.prepare(`INSERT INTO tasks (id, squad_id, parent_id, title, detail, agent, stage, status, progress, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(task.id, task.squadId, task.parentId, task.title, task.detail, task.agent, task.stage, task.status, 0, now, now);
  emit(task.squadId, "task.created", task.agent, { task });
  return task;
}

export function getTask(id: string): Task | undefined {
  const r = db.prepare("SELECT * FROM tasks WHERE id = ?").get(id);
  return r ? row(r) : undefined;
}

export function listTasks(squadId: string): Task[] {
  return (db.prepare("SELECT * FROM tasks WHERE squad_id = ? ORDER BY created_at").all(squadId) as any[]).map(row);
}

export function updateTask(id: string, patch: Partial<Pick<Task, "status" | "progress" | "stage">>, actor: string, note?: string): Task | undefined {
  const cur = getTask(id);
  if (!cur) return;
  const next: Task = { ...cur, ...patch, updatedAt: Date.now() };
  if (next.status === "done") { next.progress = 100; next.stage = "done"; }
  next.progress = Math.max(0, Math.min(100, Math.round(next.progress)));
  db.prepare("UPDATE tasks SET status = ?, progress = ?, stage = ?, updated_at = ? WHERE id = ?").run(next.status, next.progress, next.stage, next.updatedAt, id);
  emit(cur.squadId, "task.updated", actor, { task: next, note: note ?? null });
  if (next.status === "done" && cur.status !== "done" && cur.parentId) {
    const kind = (db.prepare("SELECT kind FROM squads WHERE id = ?").get(cur.squadId) as any)?.kind;
    if (kind !== "eval") snapshot(cur.squadId, `After: ${cur.title}`);
  }
  return next;
}

/** Root progress = average of its subtasks. */
export function rollup(squadId: string) {
  const all = listTasks(squadId);
  const root = all.find((t) => !t.parentId);
  const subs = all.filter((t) => t.parentId);
  if (!root || !subs.length) return { root, subs, allDone: false };
  const progress = subs.reduce((s, t) => s + t.progress, 0) / subs.length;
  const allDone = subs.every((t) => t.status === "done" || t.status === "failed");
  if (Math.round(progress) !== root.progress) updateTask(root.id, { progress, status: "in_progress" }, "atlas");
  return { root, subs, allDone };
}

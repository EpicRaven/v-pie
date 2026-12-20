import { getAgent } from "./agents.js";
import { bus, emit } from "./bus.js";
import { db } from "./db.js";
import { keywords } from "./scout.js";
import { getSetting } from "./settings.js";
import { getTask } from "./tasks.js";
import type { VEvent } from "./types.js";

/** Recall: keeps an index of short summaries (what each agent did, decided, shared, or got stuck on),
 *  each tagged with the agent it belongs to, and feeds the relevant ones to an agent when it starts work.
 *  Summaries are built from what actually happened (tasks, files, notes), not by a model, so Recall
 *  costs nothing to run, and a short brief replaces the files an agent would otherwise re-read. */

db.exec(`CREATE TABLE IF NOT EXISTS recall (id INTEGER PRIMARY KEY AUTOINCREMENT, squad_id TEXT, agent TEXT, task_id TEXT, kind TEXT, text TEXT, ts INTEGER);
CREATE INDEX IF NOT EXISTS recall_squad ON recall (squad_id, id);`);

export interface Note { id: number; squadId: string; agent: string; taskId: string | null; kind: string; text: string; ts: number }
const row = (r: any): Note => ({ id: r.id, squadId: r.squad_id, agent: r.agent, taskId: r.task_id, kind: r.kind, text: r.text, ts: r.ts });
const enabled = () => getSetting<boolean>("recall.enabled", true);
const isEval = (squadId: string) => (db.prepare("SELECT kind FROM squads WHERE id = ?").get(squadId) as any)?.kind === "eval";
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

export function addNote(squadId: string, agent: string, taskId: string | null, kind: string, text: string) {
  db.prepare("INSERT INTO recall (squad_id, agent, task_id, kind, text, ts) VALUES (?,?,?,?,?,?)").run(squadId, agent, taskId, kind, clip(text.replace(/\s+/g, " ").trim(), 420), Date.now());
}

/** Summary of a finished task: files the agent wrote for it, plus its last word on it. */
function taskSummary(squadId: string, agent: string, taskId: string, title: string, failed: boolean, note: string | null) {
  const files = (db.prepare("SELECT DISTINCT path FROM files WHERE squad_id = ? AND task_id = ? ORDER BY id").all(squadId, taskId) as any[]).map((f) => f.path);
  const said = (db.prepare(`SELECT data FROM events WHERE squad_id = ? AND actor = ? AND type IN ('post','agent.note') ORDER BY id DESC LIMIT 1`).get(squadId, agent) as any);
  const last = said ? String(JSON.parse(said.data).text ?? "") : "";
  const parts = [failed ? `could not finish “${title}”${note ? ` (${note})` : ""}` : `finished “${title}”`];
  if (files.length) parts.push(`files: ${files.slice(0, 6).join(", ")}${files.length > 6 ? ` +${files.length - 6} more` : ""}`);
  if (last) parts.push(`said: ${clip(last, 160)}`);
  return parts.join(" · ");
}

function capture(e: VEvent) {
  if (!enabled() || e.squadId.startsWith("_") || isEval(e.squadId)) return;
  const d = e.data as any;
  if (e.type === "task.updated" && d.task?.parentId && (d.task.status === "done" || d.task.status === "failed")) {
    addNote(e.squadId, d.task.agent, d.task.id, d.task.status === "done" ? "done" : "stuck", taskSummary(e.squadId, d.task.agent, d.task.id, d.task.title, d.task.status === "failed", d.note));
  } else if (e.type === "resource.shared") {
    addNote(e.squadId, e.actor, null, "shared", `shared ${d.path}${(d.to ?? []).length ? ` with ${(d.to as string[]).map((t) => getAgent(t)?.name ?? t).join(", ")}` : ""}${d.note ? `: ${d.note}` : ""}`);
  } else if (e.type === "memory.added" && d.memory?.kind !== "source") {
    addNote(e.squadId, e.actor, null, "decision", `${d.memory?.title ? d.memory.title + ": " : ""}${d.text}`);
  } else if (e.type === "plan.created") {
    const ts = (d.taskIds as string[] ?? []).map((id) => getTask(id)).filter(Boolean);
    addNote(e.squadId, "atlas", null, "plan", `plan: ${ts.map((t) => `${t!.title} → ${getAgent(t!.agent)?.name ?? t!.agent}`).join("; ")}`);
  } else if (e.type === "review.comment") {
    addNote(e.squadId, e.actor, null, "review", `review on ${d.comment?.path}${d.comment?.line ? `:${d.comment.line}` : ""}: ${d.comment?.text}`);
  }
}

/** The brief an agent gets at the start of a job: this squad's notes from teammates (newest first,
 *  most relevant to the task first), then a few matching notes from earlier squads. Capped in size. */
export function briefFor(squadId: string, agentId: string, taskText: string, maxChars = 1800): { text: string; count: number } {
  if (!enabled()) return { text: "", count: 0 };
  const kws = keywords(taskText, 8);
  const score = (n: Note) => kws.reduce((s, k) => s + (n.text.toLowerCase().includes(k) ? 1 : 0), 0) + (n.kind === "decision" ? 1 : 0);
  const here = (db.prepare("SELECT * FROM recall WHERE squad_id = ? ORDER BY id DESC LIMIT 60").all(squadId) as any[]).map(row)
    .filter((n) => !(n.agent === agentId && n.kind === "shared"))
    .map((n, i) => ({ n, s: score(n) * 3 + (n.kind === "plan" ? 4 : 0) - i * 0.05 })).sort((a, b) => b.s - a.s).map((x) => x.n);
  const before = kws.length ? (db.prepare("SELECT * FROM recall WHERE squad_id != ? AND kind IN ('done','decision','stuck') ORDER BY id DESC LIMIT 300").all(squadId) as any[]).map(row)
    .map((n) => ({ n, s: score(n) })).filter((x) => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.n) : [];
  const name = (id: string) => getAgent(id)?.name ?? id;
  const lines: string[] = []; let used = 0, count = 0;
  for (const [label, list] of [["This squad so far", here], ["From earlier squads", before]] as const) {
    const out: string[] = [];
    for (const n of list) {
      const l = `- ${name(n.agent)}: ${n.text}`;
      if (used + l.length > maxChars) break;
      out.push(l); used += l.length; count++;
    }
    if (out.length) lines.push(`${label}:`, ...out);
  }
  if (!count) return { text: "", count: 0 };
  return { text: `\n\nNotes from Recall (summaries of what the squad has done; check files only if you need detail):\n${lines.join("\n")}`, count };
}

/** Called by the orchestrator before a job starts: returns the brief and logs that Recall sent it. */
export function brief(squadId: string, agentId: string, taskId: string | null, taskText: string): string {
  if (isEval(squadId)) return "";
  const b = briefFor(squadId, agentId, taskText);
  if (b.count) emit(squadId, "recall.briefed", "recall", { to: agentId, count: b.count, taskId });
  return b.text;
}

export function recallIndex(squadId?: string) {
  const rows = (squadId
    ? db.prepare("SELECT * FROM recall WHERE squad_id = ? ORDER BY id DESC LIMIT 500").all(squadId)
    : db.prepare("SELECT * FROM recall ORDER BY id DESC LIMIT 500").all()) as any[];
  const notes = rows.map(row);
  const byAgent: Record<string, number> = {};
  for (const n of notes) byAgent[n.agent] = (byAgent[n.agent] ?? 0) + 1;
  const total = (db.prepare("SELECT COUNT(*) n FROM recall").get() as any).n;
  return { notes, byAgent, total };
}

export function startRecall() {
  bus.on("event", (e: VEvent) => { try { capture(e); } catch (err) { console.error("recall:", (err as Error).message); } });
}

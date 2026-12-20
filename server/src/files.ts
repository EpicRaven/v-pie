import fs from "node:fs";
import path from "node:path";
import { emit } from "./bus.js";
import { db, uid } from "./db.js";
import { safePath, workspaceDir } from "./sandbox.js";

/** Every write is versioned, so Review can show what each agent changed. */
export function recordWrite(squadId: string, p: string, before: string | null, after: string, author: string, taskId: string | null) {
  db.prepare("INSERT INTO files (squad_id, path, before, after, author, task_id, ts) VALUES (?,?,?,?,?,?,?)")
    .run(squadId, normal(p), before, after, author, taskId, Date.now());
}
const normal = (p: string) => p.replace(/^\.?\/+/, "");

export type DiffLine = { t: "ctx" | "add" | "del"; a?: number; b?: number; text: string };

/** Line diff via LCS (fine for the file sizes agents write). */
export function diffLines(before: string, after: string): DiffLine[] {
  const A = before ? before.split("\n") : [], B = after ? after.split("\n") : [];
  if (A.length * B.length > 4_000_000) return [...A.map((text, i) => ({ t: "del" as const, a: i + 1, text })), ...B.map((text, i) => ({ t: "add" as const, b: i + 1, text }))];
  const n = A.length, m = B.length;
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) { out.push({ t: "ctx", a: i + 1, b: j + 1, text: A[i] }); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) { out.push({ t: "del", a: i + 1, text: A[i] }); i++; }
    else { out.push({ t: "add", b: j + 1, text: B[j] }); j++; }
  }
  while (i < n) { out.push({ t: "del", a: i + 1, text: A[i] }); i++; }
  while (j < m) { out.push({ t: "add", b: j + 1, text: B[j] }); j++; }
  return out;
}

function current(squadId: string, p: string): string | null {
  try { const f = safePath(squadId, p); return fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null; } catch { return null; }
}

export function changedFiles(squadId: string) {
  const rows = db.prepare("SELECT path, before, author, task_id, ts FROM files WHERE squad_id = ? ORDER BY id").all(squadId) as any[];
  const by = new Map<string, { path: string; base: string | null; authors: Set<string>; taskIds: Set<string>; writes: number; ts: number }>();
  for (const r of rows) {
    const e = by.get(r.path) ?? { path: r.path, base: r.before, authors: new Set(), taskIds: new Set(), writes: 0, ts: r.ts };
    e.authors.add(r.author); if (r.task_id) e.taskIds.add(r.task_id); e.writes++; e.ts = r.ts;
    by.set(r.path, e);
  }
  return [...by.values()].map((e) => {
    const now = current(squadId, e.path);
    const d = diffLines(e.base ?? "", now ?? "");
    return { path: e.path, authors: [...e.authors], taskIds: [...e.taskIds], writes: e.writes, ts: e.ts, deleted: now === null,
      adds: d.filter((l) => l.t === "add").length, dels: d.filter((l) => l.t === "del").length };
  });
}

export function fileDiff(squadId: string, p: string) {
  const first = db.prepare("SELECT before FROM files WHERE squad_id = ? AND path = ? ORDER BY id LIMIT 1").get(squadId, normal(p)) as any;
  const now = current(squadId, normal(p)) ?? "";
  return { path: normal(p), lines: diffLines(first?.before ?? "", now) };
}

// ---- review comments (Sentinel's automated review + yours) ----
export function addComment(squadId: string, p: string, line: number, author: string, text: string) {
  const c = { id: uid("rc"), squadId, path: normal(p), line: Math.max(0, Math.round(line || 0)), author, text, status: "open", ts: Date.now() };
  db.prepare("INSERT INTO review_comments (id, squad_id, path, line, author, text, status, ts) VALUES (?,?,?,?,?,?,?,?)")
    .run(c.id, squadId, c.path, c.line, author, text, "open", c.ts);
  emit(squadId, "review.comment", author, { comment: c });
  return c;
}
export const listComments = (squadId: string) => (db.prepare("SELECT * FROM review_comments WHERE squad_id = ? ORDER BY ts").all(squadId) as any[])
  .map((r) => ({ id: r.id, squadId: r.squad_id, path: r.path, line: r.line, author: r.author, text: r.text, status: r.status, ts: r.ts }));
export function resolveComment(id: string) {
  const r = db.prepare("SELECT squad_id FROM review_comments WHERE id = ?").get(id) as any;
  if (!r) return false;
  db.prepare("UPDATE review_comments SET status = 'resolved' WHERE id = ?").run(id);
  emit(r.squad_id, "review.resolved", "you", { id });
  return true;
}

const SECRET = /(sk-ant-[\w-]{10,}|sk_live_[\w]{10,}|AKIA[0-9A-Z]{16}|ghp_[\w]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(password|secret|api_key)\s*[:=]\s*["'][^"']{8,}["'])/i;

/** Checks shown in Review, all derived from what actually happened in the squad. */
export function reviewChecks(squadId: string) {
  const checks: { label: string; state: "pass" | "fail" | "warn" | "none"; detail: string }[] = [];
  const runs = db.prepare(`SELECT actor, data FROM events WHERE squad_id = ? AND type = 'tool.finished' ORDER BY id`).all(squadId) as any[];
  const last = new Map<string, { exitCode: number; for: string }>();
  for (const r of runs) { const d = JSON.parse(r.data); last.set(d.command, { exitCode: d.exitCode, for: d.for }); }
  const tests = [...last.entries()].filter(([c]) => /\b(test|spec|jest|vitest|playwright|pytest)\b/.test(c));
  if (tests.length) {
    const ok = tests.filter(([, v]) => v.exitCode === 0).length;
    checks.push({ label: "Tests", state: ok === tests.length ? "pass" : "fail", detail: `${ok}/${tests.length} test commands pass` });
  } else checks.push({ label: "Tests", state: "none", detail: "no test command has run yet" });
  const types = [...last.entries()].filter(([c]) => /\b(tsc|typecheck|lint|eslint)\b/.test(c));
  if (types.length) checks.push({ label: "Type check · lint", state: types.every(([, v]) => v.exitCode === 0) ? "pass" : "fail", detail: types.map(([c]) => c).join(", ") });
  const files = changedFiles(squadId);
  const leaky = files.filter((f) => SECRET.test(current(squadId, f.path) ?? ""));
  checks.push({ label: "No secrets in diff", state: leaky.length ? "fail" : "pass", detail: leaky.length ? leaky.map((f) => f.path).join(", ") : `${files.length} files scanned` });
  const open = listComments(squadId).filter((c) => c.status === "open").length;
  checks.push({ label: open ? `${open} open review comment${open > 1 ? "s" : ""}` : "Review comments resolved", state: open ? "warn" : "pass", detail: "" });
  const tasks = db.prepare("SELECT status FROM tasks WHERE squad_id = ? AND parent_id IS NOT NULL").all(squadId) as any[];
  const done = tasks.filter((t) => t.status === "done").length;
  if (tasks.length) checks.push({ label: `Tasks ${done}/${tasks.length} done`, state: done === tasks.length ? "pass" : tasks.some((t) => t.status === "failed") ? "fail" : "warn", detail: "" });
  return checks;
}

export function listWorkspace(squadId: string) {
  const root = workspaceDir(squadId), out: { path: string; bytes: number }[] = [];
  const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git") continue;
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f); else out.push({ path: path.relative(root, f), bytes: fs.statSync(f).size }); } };
  walk(root);
  return out.slice(0, 2000);
}

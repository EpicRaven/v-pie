import fs from "node:fs";
import { agentVersions, getAgent, llmAgents } from "./agents.js";
import { emit } from "./bus.js";
import { db, json, uid } from "./db.js";
import { listWorkspace } from "./files.js";
import { runAgentTask } from "./orchestrator.js";
import { runCommand, safePath } from "./sandbox.js";
import { SYSTEM } from "./settings.js";

export type Check =
  | { type: "task_done" }
  | { type: "file_exists"; pattern: string }
  | { type: "file_contains"; pattern: string; text: string }
  | { type: "command"; command: string }
  | { type: "subtasks"; min: number; includes?: string };
export interface EvalCase { id: string; agent: string; title: string; brief: string; checks: Check[]; createdAt: number }

const caseRow = (r: any): EvalCase => ({ id: r.id, agent: r.agent, title: r.title, brief: r.brief, checks: json(r.checks, []), createdAt: r.created_at });
export const listCases = () => (db.prepare("SELECT * FROM eval_cases ORDER BY agent, created_at").all() as any[]).map(caseRow);
export function saveCase(c: Omit<EvalCase, "id" | "createdAt"> & { id?: string }) {
  const id = c.id ?? uid("ec");
  db.prepare(`INSERT INTO eval_cases (id, agent, title, brief, checks, created_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET agent = excluded.agent, title = excluded.title, brief = excluded.brief, checks = excluded.checks`)
    .run(id, c.agent, c.title, c.brief, JSON.stringify(c.checks), Date.now());
  return caseRow(db.prepare("SELECT * FROM eval_cases WHERE id = ?").get(id));
}
export const deleteCase = (id: string) => db.prepare("DELETE FROM eval_cases WHERE id = ?").run(id);

export function seedCases() {
  if ((db.prepare("SELECT COUNT(*) n FROM eval_cases").get() as any).n) return;
  const seeds: Omit<EvalCase, "id" | "createdAt">[] = [
    { agent: "atlas", title: "Plan a signup flow", brief: "Build a signup page, an API to create users and write the docs",
      checks: [{ type: "subtasks", min: 3, includes: "sentinel" }] },
    { agent: "pixel", title: "Landing page UI", brief: "Build a landing page UI with a hero section and a pricing table",
      checks: [{ type: "task_done" }, { type: "file_exists", pattern: "" }] },
    { agent: "forge", title: "Todo REST API", brief: "Build a REST API for a todo list with create, list and delete endpoints",
      checks: [{ type: "task_done" }, { type: "file_exists", pattern: "" }] },
    { agent: "sentinel", title: "Test a helper", brief: "Write and run a test for a sum(a, b) helper",
      checks: [{ type: "task_done" }, { type: "file_exists", pattern: "test" }] },
    { agent: "scribe", title: "Write a README", brief: "Write the docs: a README for a CLI tool called vpie",
      checks: [{ type: "task_done" }, { type: "file_exists", pattern: "\\.md$" }] },
  ];
  seeds.forEach(saveCase);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitDone(squadId: string, timeoutMs = 15 * 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if ((db.prepare("SELECT status FROM squads WHERE id = ?").get(squadId) as any)?.status === "done") return true;
    await sleep(300);
  }
  return false;
}

async function grade(c: EvalCase, squadId: string) {
  const files = listWorkspace(squadId).map((f) => f.path);
  const tasks = db.prepare("SELECT agent, status, parent_id FROM tasks WHERE squad_id = ?").all(squadId) as any[];
  const subs = tasks.filter((t) => t.parent_id);
  const results: { label: string; pass: boolean }[] = [];
  for (const ch of c.checks) {
    if (ch.type === "task_done") results.push({ label: "task finished", pass: subs.length > 0 && subs.every((t) => t.status === "done") });
    else if (ch.type === "file_exists") {
      const re = new RegExp(ch.pattern || ".", "i");
      results.push({ label: ch.pattern ? `a file matching /${ch.pattern}/` : "wrote at least one file", pass: files.some((f) => re.test(f)) });
    } else if (ch.type === "file_contains") {
      const re = new RegExp(ch.pattern || ".", "i");
      const hit = files.filter((f) => re.test(f)).some((f) => { try { return fs.readFileSync(safePath(squadId, f), "utf8").includes(ch.text); } catch { return false; } });
      results.push({ label: `file contains “${ch.text}”`, pass: hit });
    } else if (ch.type === "command") {
      const r = await runCommand(squadId, ch.command, true);
      results.push({ label: `\`${ch.command}\` exits 0`, pass: r.exitCode === 0 });
    } else if (ch.type === "subtasks") {
      const ok = subs.length >= ch.min && (!ch.includes || subs.some((t) => t.agent === ch.includes));
      results.push({ label: `≥${ch.min} subtasks${ch.includes ? ` incl. ${ch.includes}` : ""}`, pass: ok });
    }
  }
  return results;
}

let running: { batch: string; done: number; total: number } | null = null;
export const evalStatus = () => running;

/** Run every case (or one agent's) against each agent's current version. */
export function runEvals(agent?: string): string | null {
  if (running) return null;
  const cases = listCases().filter((c) => (!agent || c.agent === agent) && getAgent(c.agent)?.kind === "llm");
  const batch = uid("eb");
  running = { batch, done: 0, total: cases.length };
  emit(SYSTEM, "eval.started", "you", { batch, total: cases.length });
  (async () => {
    for (const c of cases) {
      const version = getAgent(c.agent)?.version ?? 1;
      const squadId = runAgentTask(c.agent, c.title, c.brief, `eval:${c.id}`);
      const finished = await waitDone(squadId);
      const checks = await grade(c, squadId);
      const score = checks.length ? checks.filter((x) => x.pass).length / checks.length : 0;
      const nh = (db.prepare("SELECT COUNT(*) n FROM inbox WHERE squad_id = ?").get(squadId) as any).n;
      const cost = (db.prepare("SELECT COALESCE(SUM(cost),0) c FROM usage WHERE squad_id = ?").get(squadId) as any).c;
      const steps = (db.prepare("SELECT COUNT(*) n FROM usage WHERE squad_id = ?").get(squadId) as any).n;
      db.prepare(`INSERT INTO eval_runs (id, batch, ts, agent, version, case_id, squad_id, score, checks, needed_human, cost, steps, status)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(uid("er"), batch, Date.now(), c.agent, version, c.id, squadId, score, JSON.stringify(checks), nh, cost, steps, finished ? "done" : "timeout");
      running!.done++;
      emit(SYSTEM, "eval.progress", "evals", { ...running!, agent: c.agent, score });
    }
    running = null;
    emit(SYSTEM, "eval.finished", "evals", { batch });
  })().catch((e) => { running = null; emit(SYSTEM, "eval.finished", "evals", { batch, error: String(e) }); });
  return batch;
}

type Run = { agent: string; version: number; score: number; cost: number; steps: number; needed_human: number; batch: string; ts: number; case_id: string; checks: string };
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function evalSummary() {
  const runs = db.prepare("SELECT * FROM eval_runs ORDER BY ts").all() as unknown as Run[];
  const cases = listCases();
  const agents = llmAgents().map((a) => {
    const mine = runs.filter((r) => r.agent === a.id);
    const byVersion = new Map<number, Run[]>();
    for (const r of mine) byVersion.set(r.version, [...(byVersion.get(r.version) ?? []), r]);
    const versions = [...byVersion.keys()].sort((x, y) => x - y);
    const latestV = versions.at(-1), prevV = versions.at(-2);
    const latestBatch = mine.at(-1)?.batch;
    const latest = latestV !== undefined ? mine.filter((r) => r.version === latestV && r.batch === [...mine].reverse().find((x) => x.version === latestV)!.batch) : [];
    const prev = prevV !== undefined ? byVersion.get(prevV)!.filter((r) => r.batch === [...byVersion.get(prevV)!].reverse()[0].batch) : [];
    const batches = [...new Set(mine.map((r) => r.batch))].slice(-8);
    const metrics = (rs: Run[]) => rs.length ? { score: mean(rs.map((r) => r.score)), cost: mean(rs.map((r) => r.cost)), steps: mean(rs.map((r) => r.steps)), human: mean(rs.map((r) => (r.needed_human ? 1 : 0))) } : null;
    const L = metrics(latest), P = metrics(prev);
    return {
      id: a.id, name: a.name, version: a.version ?? 1, testedVersion: latestV ?? null, previousVersion: prevV ?? null,
      suite: cases.filter((c) => c.agent === a.id).map((c) => c.title), cases: cases.filter((c) => c.agent === a.id).length,
      latest: L, previous: P, delta: L && P ? (L.score - P.score) * 100 : null,
      regression: !!(L && P && (P.score - L.score) * 100 > 2),
      trend: batches.map((b) => mean(mine.filter((r) => r.batch === b).map((r) => r.score))),
      lastRun: latestBatch ? mine.at(-1)!.ts : null,
      lastChecks: latest.map((r) => ({ case: cases.find((c) => c.id === r.case_id)?.title ?? r.case_id, score: r.score, checks: json(r.checks, []) })),
      versions: agentVersions(a.id).slice(0, 6).map((v) => ({ version: v.version, ts: v.ts, model: v.agent.model, prompt: v.agent.prompt })),
    };
  });
  // Tiles from real (non-eval) work in the last 7 days.
  const since = Date.now() - 7 * 86_400_000;
  const t = db.prepare(`SELECT t.status FROM tasks t JOIN squads s ON s.id = t.squad_id WHERE COALESCE(s.kind,'task') != 'eval'
    AND t.parent_id IS NOT NULL AND t.updated_at >= ?`).all(since) as any[];
  const finished = t.filter((x) => x.status === "done" || x.status === "failed");
  const squads = db.prepare(`SELECT s.id, (SELECT COUNT(*) FROM inbox i WHERE i.squad_id = s.id) n FROM squads s WHERE COALESCE(s.kind,'task') != 'eval' AND s.created_at >= ?`).all(since) as any[];
  const cost = (db.prepare(`SELECT COALESCE(SUM(u.cost),0) c FROM usage u JOIN squads s ON s.id = u.squad_id WHERE COALESCE(s.kind,'task') != 'eval' AND u.ts >= ?`).get(since) as any).c;
  const done = finished.filter((x) => x.status === "done").length;
  return {
    tiles: { success: finished.length ? done / finished.length : null, neededHuman: squads.length ? squads.filter((s) => s.n > 0).length / squads.length : null,
      costPerTask: done ? cost / done : null, regressions: agents.filter((a) => a.regression).length },
    agents, cases, running,
  };
}

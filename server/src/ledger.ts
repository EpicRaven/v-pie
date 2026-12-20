import { config } from "./config.js";
import { db } from "./db.js";

/** USD per million tokens. Cache writes use the 5-minute TTL price (1.25x input).
 *  Prices from the Claude docs at time of writing - verify against the pricing page. */
const PRICES: Record<string, { in: number; out: number; read: number }> = {
  "claude-opus-5-5": { in: 4, out: 20, read: 0.2 },
  "claude-sonnet-5-5": { in: 2, out: 10, read: 0.1 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, read: 0.01 },
};
const FALLBACK = { in: 4, out: 20, read: 0.4 };

export interface Usage { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number | null; cache_read_input_tokens?: number | null }

export function record(squadId: string, taskId: string | null, agent: string, model: string, u: Usage) {
  const p = PRICES[model] ?? FALLBACK;
  const write = u.cache_creation_input_tokens ?? 0, read = u.cache_read_input_tokens ?? 0;
  const cost = (u.input_tokens * p.in + write * p.in * 1.25 + read * p.read + u.output_tokens * p.out) / 1e6;
  const uncached = ((u.input_tokens + write + read) * p.in + u.output_tokens * p.out) / 1e6;
  db.prepare(`INSERT INTO usage (ts, squad_id, task_id, agent, model, input, cache_write, cache_read, output, cost, uncached_cost)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(Date.now(), squadId, taskId, agent, model, u.input_tokens, write, read, u.output_tokens, cost, uncached);
  return { cost, uncached };
}

const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function spentToday(): number {
  return (db.prepare("SELECT COALESCE(SUM(cost),0) c FROM usage WHERE ts >= ?").get(startOfDay()) as any).c;
}
export function spentOnTask(taskId: string): number {
  return (db.prepare("SELECT COALESCE(SUM(cost),0) c FROM usage WHERE task_id = ?").get(taskId) as any).c;
}

/** Returns a reason string if the next call would break a budget, else null. */
export function overBudget(taskId: string | null, taskBudget: number): string | null {
  if (spentToday() >= config.dailyBudgetUsd) return `daily budget of $${config.dailyBudgetUsd} reached`;
  if (taskId && spentOnTask(taskId) >= taskBudget) return `task budget of $${taskBudget} reached`;
  return null;
}

export function wallet() {
  const since = startOfDay();
  const tot = db.prepare(`SELECT COALESCE(SUM(cost),0) cost, COALESCE(SUM(uncached_cost),0) uncached,
    COALESCE(SUM(cache_read),0) rd, COALESCE(SUM(cache_write),0) wr, COALESCE(SUM(input),0) inp, COUNT(*) calls FROM usage WHERE ts >= ?`).get(since) as any;
  const per = db.prepare(`SELECT agent, model, SUM(cost) cost, SUM(cache_read) rd, SUM(cache_write) wr, SUM(input) inp, SUM(output) out, COUNT(*) calls
    FROM usage WHERE ts >= ? GROUP BY agent, model ORDER BY cost DESC`).all(since) as any[];
  const hit = (rd: number, wr: number, inp: number) => (rd + wr + inp ? rd / (rd + wr + inp) : 0);
  return {
    spentToday: tot.cost, wouldHaveCost: tot.uncached, savedToday: tot.uncached - tot.cost,
    cacheHitRate: hit(tot.rd, tot.wr, tot.inp), calls: tot.calls, dailyBudget: config.dailyBudgetUsd,
    perAgent: per.map((r) => ({ ...r, hitRate: hit(r.rd, r.wr, r.inp) })),
  };
}

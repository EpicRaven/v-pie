import { budgets, getSetting, setSetting } from "./settings.js";
import { db } from "./db.js";
import { priceFor } from "./providers.js";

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
  // Other providers: the prices you set for them (unset → $0 and the Wallet flags it); local models are free.
  const p = PRICES[model] ?? (model.startsWith("key_") ? priceFor(model) ?? { in: 0, out: 0, read: 0 } : FALLBACK);
  const write = u.cache_creation_input_tokens ?? 0, read = u.cache_read_input_tokens ?? 0;
  const cost = (u.input_tokens * p.in + write * p.in * 1.25 + read * p.read + u.output_tokens * p.out) / 1e6;
  const uncached = ((u.input_tokens + write + read) * p.in + u.output_tokens * p.out) / 1e6;
  db.prepare(`INSERT INTO usage (ts, squad_id, task_id, agent, model, input, cache_write, cache_read, output, cost, uncached_cost)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(Date.now(), squadId, taskId, agent, model, u.input_tokens, write, read, u.output_tokens, cost, uncached);
  return { cost, uncached };
}

export const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
/** You chose "continue anyway" today: the daily cap doesn't pause or ask again until midnight. */
export const dailyOverridden = () => getSetting<number>("budgetOverrideDay", 0) === startOfDay();
export const setDailyOverride = () => setSetting("budgetOverrideDay", startOfDay());

export function spentToday(): number {
  return (db.prepare("SELECT COALESCE(SUM(cost),0) c FROM usage WHERE ts >= ?").get(startOfDay()) as any).c;
}
export function spentOnTask(taskId: string): number {
  return (db.prepare("SELECT COALESCE(SUM(cost),0) c FROM usage WHERE task_id = ?").get(taskId) as any).c;
}

/** Returns a reason string if the next call would break a budget, else null. */
export function overBudget(taskId: string | null, taskBudget: number, agent?: { id: string; dailyBudgetUsd?: number }): string | null {
  const b = budgets();
  if (!dailyOverridden() && spentToday() >= b.daily) return `daily budget of $${b.daily} reached`;
  if (agent?.dailyBudgetUsd) {
    const mine = (db.prepare("SELECT COALESCE(SUM(cost),0) c FROM usage WHERE agent = ? AND ts >= ?").get(agent.id, startOfDay()) as any).c;
    if (mine >= agent.dailyBudgetUsd) return `${agent.id}'s daily budget of $${agent.dailyBudgetUsd} reached`;
  }
  if (taskId && spentOnTask(taskId) >= taskBudget) return `task budget of $${taskBudget} reached`;
  return null;
}

export function wallet() {
  const since = startOfDay(), yday = since - 86_400_000;
  const totals = (from: number, to: number) => db.prepare(`SELECT COALESCE(SUM(cost),0) cost, COALESCE(SUM(uncached_cost),0) uncached,
    COALESCE(SUM(cache_read),0) rd, COALESCE(SUM(cache_write),0) wr, COALESCE(SUM(input),0) inp, COALESCE(SUM(output),0) out, COUNT(*) calls
    FROM usage WHERE ts >= ? AND ts < ?`).get(from, to) as any;
  const tot = totals(since, Date.now() + 1), prev = totals(yday, since);
  const per = db.prepare(`SELECT agent, model, SUM(cost) cost, SUM(cache_read) rd, SUM(cache_write) wr, SUM(input) inp, SUM(output) out, COUNT(*) calls
    FROM usage WHERE ts >= ? GROUP BY agent, model ORDER BY cost DESC`).all(since) as any[];
  const hit = (rd: number, wr: number, inp: number) => (rd + wr + inp ? rd / (rd + wr + inp) : 0);
  // What today would have cost with every call on Opus (same caching): the saving from model routing.
  const o = PRICES["claude-opus-5-5"];
  const allOpus = per.reduce((s, r) => s + (r.inp * o.in + r.wr * o.in * 1.25 + r.rd * o.read + r.out * o.out) / 1e6, 0);
  const toolCacheHits = (db.prepare(`SELECT COUNT(*) n FROM events WHERE type = 'tool.finished' AND ts >= ? AND json_extract(data, '$.cached') = 1`).get(since) as any).n;
  const toolRuns = (db.prepare(`SELECT COUNT(*) n FROM events WHERE type = 'tool.finished' AND ts >= ?`).get(since) as any).n;
  const finished = (db.prepare(`SELECT COUNT(*) n FROM tasks WHERE parent_id IS NOT NULL AND status = 'done' AND updated_at >= ?`).get(since) as any).n;
  return {
    spentToday: tot.cost, wouldHaveCost: tot.uncached, savedToday: tot.uncached - tot.cost,
    cacheHitRate: hit(tot.rd, tot.wr, tot.inp), cacheHitRateYesterday: prev.calls ? hit(prev.rd, prev.wr, prev.inp) : null,
    calls: tot.calls, dailyBudget: budgets().daily, taskBudget: budgets().task,
    tokens: { read: tot.rd, write: tot.wr, uncached: tot.inp, output: tot.out },
    allOpusCost: allOpus, toolCacheHits, toolRuns, finishedTasks: finished, costPerTask: finished ? tot.cost / finished : null,
    perAgent: per.map((r) => ({ ...r, hitRate: hit(r.rd, r.wr, r.inp) })),
  };
}

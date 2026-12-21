import Anthropic from "@anthropic-ai/sdk";
import { dailyOverridden, setDailyOverride, spentToday, startOfDay } from "./ledger.js";
import { audit, budgets, getSetting, setSetting } from "./settings.js";

/** A hold pauses every squad until a time, then work picks up where it stopped.
 *  - budget:  today's spend is near the daily budget; resumes at midnight when the budget resets.
 *  - credits: the Anthropic account is out of credit; checks again every 30 minutes.
 *  - rate:    rate limited or overloaded; waits the retry-after time (with backoff). */
export type HoldKind = "budget" | "credits" | "rate";
export interface Hold { kind: HoldKind; reason: string; since: number; until: number }

const CREDIT_RECHECK_MS = 30 * 60_000;
let hold: Hold | null = getSetting<Hold | null>("hold", null);
let rateStrikes = 0;

export const nextReset = () => startOfDay() + 86_400_000;
export const pauseAtPct = () => getSetting<number>("pauseAtPct", 95);
export function setPauseAtPct(p: number) {
  const v = Math.min(100, Math.max(50, Math.round(p)));
  setSetting("pauseAtPct", v);
  audit("budget.changed", "you", { pauseAtPct: v });
  return v;
}

function save(h: Hold | null) { hold = h; setSetting("hold", h); }

export function startHold(kind: HoldKind, reason: string, until: number) {
  const fresh = !hold || hold.kind !== kind;
  save({ kind, reason, since: fresh ? Date.now() : hold!.since, until });
  if (fresh) audit("hold.started", "ledger", { kind, reason, until });
}

export function endHold(by: "auto" | "you") {
  if (!hold) return;
  const h = hold;
  save(null);
  if (h.kind === "rate") rateStrikes = 0;
  // Resuming a budget hold by hand means "keep going today".
  if (by === "you" && h.kind === "budget") setDailyOverride();
  audit("hold.ended", by === "you" ? "you" : "ledger", { kind: h.kind, by });
}

/** Today's spend vs the pause threshold, unless you chose to continue past it today. */
export function nearCap(): string | null {
  if (dailyOverridden()) return null;
  const daily = budgets().daily, spent = spentToday(), pct = pauseAtPct();
  if (spent < daily * pct / 100) return null;
  return `$${spent.toFixed(2)} of today's $${daily} budget used (pauses at ${pct}%)`;
}

/** Current hold, after clearing one whose time is up and starting one if the budget is near its cap. */
export function holdState(): Hold | null {
  if (hold && Date.now() >= hold.until) {
    // A budget hold only ends once the day has rolled over (and the new day is under the cap).
    if (hold.kind !== "budget" || !nearCap()) endHold("auto");
    else save({ ...hold, until: nextReset() });
  }
  if (!hold) { const r = nearCap(); if (r) startHold("budget", r, nextReset()); }
  return hold;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Agents call this before every model call; it returns once no hold is active. */
export async function waitForCredits(): Promise<void> {
  for (let h = holdState(); h; h = holdState()) await sleep(Math.max(200, Math.min(5000, h.until - Date.now())));
}

/** Turn an API error into a hold, or null when it isn't about credits or capacity. */
export function holdForError(e: unknown): Hold | null {
  if (!(e instanceof Anthropic.APIError)) return null;
  const msg = `${e.message ?? ""} ${JSON.stringify((e as any).error ?? "")}`;
  if ((e.status === 400 || e.status === 402 || e.status === 403) && /credit balance|billing|insufficient|purchase credits|quota/i.test(msg)) {
    startHold("credits", "Your Anthropic credit balance is too low. Add credits and V-Pie carries on; it checks again every 30 minutes.", Date.now() + CREDIT_RECHECK_MS);
    return hold;
  }
  if (e.status === 429 || e.status === 529 || e.status === 503) {
    rateStrikes++;
    const after = Number((e.headers as any)?.get?.("retry-after"));
    const ms = Number.isFinite(after) && after > 0 ? after * 1000 : Math.min(15 * 60_000, 15_000 * 2 ** (rateStrikes - 1));
    startHold("rate", e.status === 429 ? "The model provider's rate limit was reached. Waiting, then resuming." : "The model provider is overloaded. Waiting, then resuming.", Date.now() + ms);
    return hold;
  }
  return null;
}

/** A successful call ends rate backoff. */
export function callSucceeded() { rateStrikes = 0; }

export function holdInfo() {
  const h = holdState();
  return { hold: h, spentToday: spentToday(), daily: budgets().daily, pauseAtPct: pauseAtPct(), resetsAt: nextReset(), overriddenToday: dailyOverridden() };
}

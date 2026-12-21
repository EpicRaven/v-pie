import Anthropic from "@anthropic-ai/sdk";
import { dailyOverridden, setDailyOverride, spentToday, startOfDay } from "./ledger.js";
import { audit, budgets, getSetting, setSetting } from "./settings.js";
import { NetError } from "./net.js";

/** A hold pauses every squad until a time, then work picks up where it stopped.
 *  - budget:  today's spend is near the daily budget; resumes at midnight when the budget resets.
 *  - credits: the Anthropic account is out of credit; checks again every 30 minutes.
 *  - rate:    rate limited or overloaded; waits the retry-after time (with backoff).
 *  - network: the model provider can't be reached; retries with growing gaps (20s … 5 min). */
export type HoldKind = "budget" | "credits" | "rate" | "network";
export interface Hold { kind: HoldKind; reason: string; since: number; until: number }

const CREDIT_RECHECK_MS = 30 * 60_000;
let hold: Hold | null = getSetting<Hold | null>("hold", null);
let rateStrikes = 0, netStrikes = 0;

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
  if (e instanceof NetError) {
    netStrikes++;
    const ms = Math.min(5 * 60_000, 20_000 * 2 ** (netStrikes - 1));
    startHold("network", `${e.message} Squads wait and try again on their own.`, Date.now() + ms);
    return hold;
  }
  // Anthropic SDK errors and other providers' errors both carry an HTTP status.
  const status = (e as any)?.status;
  if (!(e instanceof Anthropic.APIError) && !(e instanceof Error && typeof status === "number")) return null;
  const anth = e instanceof Anthropic.APIError;
  const msg = `${(e as Error).message ?? ""} ${JSON.stringify((e as any).error ?? "")}`;
  if ((status === 400 || status === 402 || status === 403) && /credit balance|billing|insufficient|purchase credits|quota|balance/i.test(msg)) {
    startHold("credits", anth ? "Your Anthropic credit balance is too low. Add credits and V-Pie carries on; it checks again every 30 minutes."
      : `${(e as Error).message.split(":")[0]} says the account is out of credit or quota. Top it up and V-Pie carries on; it checks again every 30 minutes.`, Date.now() + CREDIT_RECHECK_MS);
    return hold;
  }
  // Some providers answer 429 when the real problem is quota: out of credit, or a free model's daily cap.
  // Retrying those every few seconds never helps, so they get a long hold and a message that says what to do.
  const who = anth ? "Anthropic" : ((e as Error).message.split(/ \d{3}:/)[0] || "The model provider");
  const detail = providerDetail(e);
  if (status === 429 && /insufficient_quota|exceeded your current quota|quota exceeded|free-models-per-day|per[- ]day|daily (limit|quota)|requests per day|RPD/i.test(msg)) {
    const reset = resetAt(e) ?? Date.now() + 60 * 60_000;
    startHold("credits", `${who} says this model's quota is used up${detail ? ` (${detail})` : ""}. Switch the agents to another model in Models & Keys, add credit, or wait until ${new Date(reset).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.`, reset);
    return hold;
  }
  if (status === 429 || status === 529 || status === 503 || status === 502) {
    rateStrikes++;
    calmUntil = Date.now() + 10 * 60_000; calmOk = 0; // one call at a time for a while after a rate limit
    const backoff = Math.min(15 * 60_000, 15_000 * 2 ** (rateStrikes - 1));
    const asked = resetAt(e);
    const until = Math.max(Date.now() + 2000, asked ?? Date.now() + backoff);
    const secs = Math.round((until - Date.now()) / 1000);
    const wait = secs >= 90 ? `${Math.round(secs / 60)} min` : `${secs}s`;
    startHold("rate", status === 429
      ? `${who} rate limit reached${detail ? ` (${detail})` : ""}. Waiting ${wait}, then resuming one agent at a time.${rateStrikes >= 3 ? " This keeps happening: a paid model or a different provider in Models & Keys avoids it." : ""}`
      : `${who} is overloaded. Waiting ${wait}, then resuming.`, until);
    return hold;
  }
  return null;
}

/** When the provider says it can take another call: Retry-After (seconds or a date), OpenRouter's X-RateLimit-Reset (epoch ms)
 *  or OpenAI's x-ratelimit-reset-requests / -tokens ("1s", "6m0s"). Capped at a day. */
function resetAt(e: unknown): number | null {
  const h = (e as any)?.headers; const get = (k: string): string | null => (typeof h?.get === "function" ? h.get(k) : h?.[k]) ?? null;
  const now = Date.now(), cap = (t: number) => (t > now ? Math.min(t, now + 86_400_000) : null);
  const ra = get("retry-after");
  if (ra) { const n = Number(ra); if (Number.isFinite(n) && n > 0) return cap(now + n * 1000); const d = Date.parse(ra); if (d) return cap(d); }
  const xr = Number(get("x-ratelimit-reset"));
  if (Number.isFinite(xr) && xr > 0) return cap(xr > 1e12 ? xr : xr > 1e9 ? xr * 1000 : now + xr * 1000);
  const dur = [get("x-ratelimit-reset-requests"), get("x-ratelimit-reset-tokens")].filter(Boolean).map((v) => {
    let ms = 0; for (const [, n, u] of String(v).matchAll(/([\d.]+)(ms|h|m|s)/g)) ms += Number(n) * ({ ms: 1, s: 1000, m: 60_000, h: 3_600_000 } as any)[u]; return ms;
  }).filter((x) => x > 0);
  return dur.length ? cap(now + Math.max(...dur)) : null;
}

/** The provider's own words, shortened, so you can see which limit it was. */
function providerDetail(e: unknown): string {
  const b = (e as any)?.error; const raw = b?.error?.message ?? b?.message ?? (typeof b?.error === "string" ? b.error : "") ?? "";
  return String(raw).replace(/\s+/g, " ").trim().slice(0, 140);
}

/** After a rate limit, calls go out one at a time, a little apart, for ten minutes. Without this every agent
 *  that was waiting fires at the same instant when the hold ends and trips the limit again. */
let calmUntil = 0, calmOk = 0, gate: Promise<void> = Promise.resolve();
export const calm = () => Date.now() < calmUntil;
export function rateGate<T>(fn: () => Promise<T>): Promise<T> {
  if (!calm()) return fn();
  const run = gate.then(async () => { await waitForCredits(); return fn(); });
  gate = run.then(() => sleep(1500), () => sleep(1500)) as Promise<void>;
  return run;
}

/** A successful call ends rate backoff. */
export function callSucceeded() { rateStrikes = 0; netStrikes = 0; if (calmUntil && ++calmOk >= 5) calmUntil = 0; } // five clean calls in a row end the slow start

export function holdInfo() {
  const h = holdState();
  return { hold: h, spentToday: spentToday(), daily: budgets().daily, pauseAtPct: pauseAtPct(), resetsAt: nextReset(), overriddenToday: dailyOverridden() };
}

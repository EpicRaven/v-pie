import { emit } from "./bus.js";
import { config } from "./config.js";
import { db, json } from "./db.js";

export function getSetting<T>(key: string, fallback: T): T {
  const r = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as any;
  return r ? json<T>(r.value, fallback) : fallback;
}
export function setSetting(key: string, value: unknown) {
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, JSON.stringify(value));
}

/** Global events (policy changes, keys, connections) go to this stream; the audit log reads it. */
export const SYSTEM = "_system";
export const audit = (type: string, actor: string, data: Record<string, unknown>) => emit(SYSTEM, type, actor, data);

export type Action = "allow" | "ask" | "block";
export const POLICY_CATEGORIES = [
  { id: "read", label: "Read files & code", hint: "inside the squad workspace" },
  { id: "write", label: "Write files", hint: "inside the squad workspace" },
  { id: "shell", label: "Run shell commands", hint: "allowlisted commands in the sandbox" },
  { id: "packages", label: "Install packages", hint: "npm / pnpm / yarn install" },
  { id: "network", label: "Network access", hint: "curl, wget, ssh and similar" },
  { id: "database", label: "Write to databases", hint: "migrations, psql, DROP …" },
  { id: "deploy", label: "Merge, push or deploy", hint: "git push / merge / reset, deploy CLIs" },
  { id: "delete", label: "Delete files", hint: "rm inside the workspace" },
  { id: "mcp", label: "Use connected MCP tools", hint: "Stripe, Slack, GitHub … once you connect them" },
] as const;
export type Category = (typeof POLICY_CATEGORIES)[number]["id"];

const DEFAULTS: Record<Category, Action> = {
  read: "allow", write: "allow", shell: "allow", packages: "ask", network: "ask", database: "ask", deploy: "ask", delete: "ask", mcp: "allow",
};
export const policies = (): Record<Category, Action> => ({ ...DEFAULTS, ...getSetting<Partial<Record<Category, Action>>>("policies", {}) });
export function setPolicies(next: Partial<Record<Category, Action>>) {
  const cur = policies();
  const changed = Object.entries(next).filter(([k, v]) => k in DEFAULTS && ["allow", "ask", "block"].includes(String(v)) && cur[k as Category] !== v);
  if (!changed.length) return cur;
  const merged = { ...cur, ...Object.fromEntries(changed) };
  setSetting("policies", merged);
  for (const [k, v] of changed) audit("policy.changed", "you", { category: k, from: cur[k as Category], to: v });
  return merged;
}

export const budgets = () => getSetting("budgets", { daily: config.dailyBudgetUsd, task: config.taskBudgetUsd });
export function setBudgets(b: { daily?: number; task?: number }) {
  const cur = budgets();
  const next = { daily: b.daily && b.daily > 0 ? b.daily : cur.daily, task: b.task && b.task > 0 ? b.task : cur.task };
  setSetting("budgets", next);
  audit("budget.changed", "you", { from: cur, to: next });
  return next;
}

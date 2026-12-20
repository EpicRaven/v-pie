import { policies, type Action, type Category } from "./settings.js";

/** Allow / ask / block for shell commands. Each command falls into one category; the
 *  workspace policy (Governance) decides what happens. A few commands are always blocked. */
export type Decision = { action: Action; risk: "low" | "medium" | "high"; reason: string; category: Category | "hard" };
export type Autonomy = "strict" | "default" | "auto";

const HARD_BLOCK: [RegExp, string][] = [
  [/\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~)(\s|$)/, "deletes the filesystem root or home"],
  [/\bgit\s+push\b.*(--force|-f)\b/, "force-push"],
  [/\b(mkfs|shutdown|reboot|dd\s+if=)/, "destructive system command"],
  [/:\(\)\s*\{/, "fork bomb"],
];
const CATEGORIES: [RegExp, Category, string, Decision["risk"]][] = [
  [/\b(prisma\s+migrate|psql|mysql|DROP\s+TABLE)\b/i, "database", "writes to a database", "high"],
  [/\bgit\s+(push|merge|rebase|reset)\b/, "deploy", "changes git history or remotes", "high"],
  [/\b(deploy|vercel|fly\s+deploy|kubectl)\b/, "deploy", "deploys", "high"],
  [/\b(curl|wget|ssh|scp|nc)\b/, "network", "network access outside the sandbox", "medium"],
  [/\b(npm|pnpm|yarn)\s+(install|add|i)\b/, "packages", "installs packages", "medium"],
  [/\brm\b/, "delete", "deletes files", "medium"],
];
const ALLOW = /^(ls|cat|pwd|echo|head|tail|wc|grep|find|tree|node|npx\s+tsc|npm\s+(test|run\s+(test|lint|build|typecheck))|git\s+(status|diff|log|show)|mkdir|touch|python3?)\b/;

const stricter = (a: Action, autonomy: Autonomy): Action => (autonomy === "strict" && a === "allow" ? "ask" : a);

export function checkCommand(cmd: string, autonomy: Autonomy = "default"): Decision {
  for (const [re, why] of HARD_BLOCK) if (re.test(cmd)) return { action: "block", risk: "high", reason: `${why} (always blocked)`, category: "hard" };
  const pol = policies();
  for (const [re, cat, why, risk] of CATEGORIES)
    if (re.test(cmd)) return { action: stricter(pol[cat], autonomy), risk, reason: `${why} · policy: ${pol[cat]}`, category: cat };
  if (pol.shell === "block") return { action: "block", risk: "low", reason: "shell commands are blocked by policy", category: "shell" };
  if (ALLOW.test(cmd.trim())) return { action: stricter(pol.shell, autonomy), risk: "low", reason: "on the allowlist", category: "shell" };
  // Unknown commands ask, unless the agent runs on full auto and shell is allowed.
  return { action: autonomy === "auto" && pol.shell === "allow" ? "allow" : "ask", risk: "low", reason: "not on the allowlist", category: "shell" };
}

/** Policy for non-shell tools (read/write files, MCP). */
export function checkTool(category: "read" | "write" | "mcp", autonomy: Autonomy = "default"): Action {
  return category === "mcp" ? policies().mcp : stricter(policies()[category], autonomy);
}

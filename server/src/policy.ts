/** Allow / ask / block for shell commands. Workspace defaults; make stricter, never looser,
 *  per squad or agent. Anything not matched asks the human via the Inbox. */
export type Decision = { action: "allow" | "ask" | "block"; risk: "low" | "medium" | "high"; reason: string };

const BLOCK: [RegExp, string][] = [
  [/\brm\s+-[a-z]*r[a-z]*f?\s+(\/|~)(\s|$)/, "deletes the filesystem root or home"],
  [/\bgit\s+push\b.*(--force|-f)\b/, "force-push"],
  [/\b(mkfs|shutdown|reboot|dd\s+if=)/, "destructive system command"],
  [/:\(\)\s*\{/, "fork bomb"],
];
const ASK: [RegExp, string, Decision["risk"]][] = [
  [/\b(curl|wget|ssh|scp|nc)\b/, "network access outside the allowlist", "medium"],
  [/\b(npm|pnpm|yarn)\s+(install|add|i)\b/, "installs packages", "medium"],
  [/\b(prisma\s+migrate|psql|mysql|DROP\s+TABLE)\b/i, "writes to a database", "high"],
  [/\bgit\s+(push|merge|rebase|reset)\b/, "changes git history or remotes", "high"],
  [/\b(deploy|vercel|fly\s+deploy|kubectl)\b/, "deploys", "high"],
  [/\brm\b/, "deletes files", "medium"],
];
const ALLOW = /^(ls|cat|pwd|echo|head|tail|wc|grep|find|tree|node|npx\s+tsc|npm\s+(test|run\s+(test|lint|build|typecheck))|git\s+(status|diff|log|show)|mkdir|touch|python3?)\b/;

export function checkCommand(cmd: string): Decision {
  for (const [re, why] of BLOCK) if (re.test(cmd)) return { action: "block", risk: "high", reason: why };
  for (const [re, why, risk] of ASK) if (re.test(cmd)) return { action: "ask", risk, reason: why };
  if (ALLOW.test(cmd.trim())) return { action: "allow", risk: "low", reason: "on the allowlist" };
  return { action: "ask", risk: "low", reason: "not on the allowlist" };
}

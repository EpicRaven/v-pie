import { getAgent } from "./agents.js";
import { listInbox, resolveItem } from "./inbox.js";
import { checkCommand, checkTool } from "./policy.js";
import { audit } from "./settings.js";

/** A policy or autonomy change applies at once: approvals already waiting are re-checked against the new rules.
 *  Now allowed: approved (the agent carries on). Now blocked: denied, and the agent is told why. Still "ask": left for you.
 *  Remote-machine commands keep waiting: their machine's own mode also decides. */
export function reapplyPolicies(onlyAgent?: string): { approved: number; denied: number } {
  let approved = 0, denied = 0;
  for (const it of listInbox("pending")) {
    if (it.kind !== "approval" || it.detail?.machine) continue;
    if (onlyAgent && it.agent !== onlyAgent) continue;
    const autonomy = getAgent(it.agent)?.autonomy ?? "default";
    const action = it.detail?.command ? checkCommand(String(it.detail.command), autonomy).action
      : it.detail?.path ? checkTool("write", autonomy) : "ask";
    if (action === "allow" && resolveItem(it.id, { decision: "approved", response: "allowed by your policy change" }, "governance")) approved++;
    if (action === "block" && resolveItem(it.id, { decision: "denied", response: "Blocked by the workspace policy you just set. Find another way." }, "governance")) denied++;
  }
  if (approved || denied) audit("policy.applied", "you", { approved, denied, agent: onlyAgent ?? null });
  return { approved, denied };
}

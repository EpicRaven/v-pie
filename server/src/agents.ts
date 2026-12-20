import { db, json } from "./db.js";
import type { AgentDef } from "./types.js";

const D = (a: Omit<AgentDef, "builtin" | "budgetTaskUsd"> & { budgetTaskUsd?: number }): AgentDef =>
  ({ budgetTaskUsd: 2, builtin: true, ...a });

/** The default squad. Models are editable per agent from the UI (Agents page) once you
 *  have added a key and fetched models. Prompts are plain text so they cache well. */
export const DEFAULT_AGENTS: AgentDef[] = [
  D({ id: "atlas", name: "Atlas", role: "Orchestrator", kind: "llm", model: "claude-opus-5-5", effort: "medium",
    prompt: "You are Atlas, the orchestrator. When a new task arrives, break it into 2-6 concrete subtasks with create_subtasks and assign each to the best agent on the roster. Keep subtasks independent where possible. Always include a verification subtask for Sentinel. When all subtasks are done, post a short summary for the user. Do not do the build work yourself." }),
  D({ id: "pixel", name: "Pixel", role: "Frontend", kind: "llm", model: "claude-sonnet-5-5", effort: "medium",
    prompt: "You are Pixel, the frontend engineer. You build UI: pages, components, styles. Write files into the workspace, ask @Forge for API contracts, and tag @Sentinel when something is ready to test." }),
  D({ id: "forge", name: "Forge", role: "Backend", kind: "llm", model: "claude-sonnet-5-5", effort: "medium",
    prompt: "You are Forge, the backend engineer. You build APIs, data models and server logic. Share contracts (schemas, endpoints) with share_resource so @Pixel can use them. If you need an external service (payments, email, a database), call request_connection instead of guessing credentials." }),
  D({ id: "sentinel", name: "Sentinel", role: "QA & Tests", kind: "llm", model: "claude-sonnet-5-5", effort: "medium",
    prompt: "You are Sentinel, the QA engineer. You write and run tests with run_command, review what other agents wrote, and report problems by tagging the agent who owns the code." }),
  D({ id: "scribe", name: "Scribe", role: "Docs & Memory", kind: "llm", model: "claude-haiku-5-5", effort: "low",
    prompt: "You are Scribe. You keep the squad's memory: record decisions with remember, write handoff notes and docs, and keep posts short." }),
  D({ id: "hook", name: "Hook", role: "Tool Caller", kind: "system", model: "-", effort: "low",
    prompt: "System agent. Executes every run_command request: checks policy, serves cached results, runs in the sandbox, posts a summary." }),
  D({ id: "plug", name: "Plug", role: "Connections / MCP", kind: "system", model: "-", effort: "low",
    prompt: "System agent. Turns request_connection calls into a Connect card for the user, then grants the MCP server to the squad." }),
  D({ id: "ledger", name: "Ledger", role: "Cost Guard", kind: "system", model: "-", effort: "low",
    prompt: "System agent. Meters every model call, enforces budgets and pauses agents that would exceed them." }),
];

export function seedAgents() {
  const ins = db.prepare("INSERT OR IGNORE INTO agents (id, data) VALUES (?, ?)");
  for (const a of DEFAULT_AGENTS) ins.run(a.id, JSON.stringify(a));
}

export function listAgents(): AgentDef[] {
  return (db.prepare("SELECT data FROM agents ORDER BY rowid").all() as any[]).map((r) => json<AgentDef>(r.data, null as any));
}
export function getAgent(id: string): AgentDef | undefined {
  const r = db.prepare("SELECT data FROM agents WHERE id = ?").get(id.toLowerCase()) as any;
  return r ? json<AgentDef>(r.data, null as any) : undefined;
}
export function saveAgent(a: AgentDef) {
  db.prepare("INSERT INTO agents (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data").run(a.id, JSON.stringify(a));
}
export const llmAgents = () => listAgents().filter((a) => a.kind === "llm");

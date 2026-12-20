import { db, json } from "./db.js";
import type { AgentDef } from "./types.js";

type Seed = Omit<AgentDef, "builtin" | "budgetTaskUsd"> & { budgetTaskUsd?: number };
const D = (a: Seed): AgentDef => ({ budgetTaskUsd: 2, builtin: true, version: 1, autonomy: "default", tools: [], ...a });

/** Tool groups shown in the UI. Every agent is sent the same tool list (cache-friendly);
 *  groups are enforced when a tool runs. post_message / update_task / share_resource are always on. */
export const TOOL_GROUPS: Record<string, string[]> = {
  "files.read": ["read_file", "list_files"],
  "files.write": ["write_file"],
  shell: ["run_command"],
  memory: ["remember", "read_memory"],
  connections: ["request_connection"],
  ask: ["ask_human"],
  review: ["review_comment"],
  skills: ["use_skill"],
  remote: ["remote_exec", "remote_read_file"],
};

/** The default squad. Models are editable per agent once you add a key and fetch models.
 *  Prompts are plain text so they cache well. */
export const DEFAULT_AGENTS: AgentDef[] = [
  D({ id: "atlas", name: "Atlas", role: "Orchestrator", kind: "llm", model: "claude-opus-5-5", effort: "medium",
    bio: "Breaks tasks down, assigns roles, keeps the plan moving and unblocks.", tasks: ["planning", "coordination"],
    prompt: "You are Atlas, the orchestrator. When a new task arrives, break it into 2-6 concrete subtasks with create_subtasks and assign each to the best agent on the roster. Keep subtasks independent where possible. Always include a verification subtask for Sentinel. When all subtasks are done, post a short summary for the user. Do not do the build work yourself." }),
  D({ id: "pixel", name: "Pixel", role: "Frontend", kind: "llm", model: "claude-sonnet-5-5", effort: "medium",
    bio: "UI, components, styles, and screenshots of what it built.", tasks: ["ui", "pages", "components", "styles"],
    prompt: "You are Pixel, the frontend engineer. You build UI: pages, components, styles. Write files into the workspace, ask @Forge for API contracts, and tag @Sentinel when something is ready to test. When you build something visual, also write a small SVG preview of it under previews/ and share it so the squad can see it." }),
  D({ id: "forge", name: "Forge", role: "Backend", kind: "llm", model: "claude-sonnet-5-5", effort: "medium",
    bio: "APIs, data models, migrations and server logic.", tasks: ["api", "backend", "database", "integrations"],
    prompt: "You are Forge, the backend engineer. You build APIs, data models and server logic. Share contracts (schemas, endpoints) with share_resource so @Pixel can use them. If you need an external service (payments, email, a database), call request_connection instead of guessing credentials." }),
  D({ id: "sentinel", name: "Sentinel", role: "QA & Tests", kind: "llm", model: "claude-sonnet-5-5", effort: "medium",
    bio: "Writes and runs tests, reviews the diff, blocks bad merges.", tasks: ["tests", "review", "qa"],
    prompt: "You are Sentinel, the QA engineer. You write and run tests with run_command, review what other agents wrote (leave review_comment on specific lines), and report problems by tagging the agent who owns the code." }),
  D({ id: "scribe", name: "Scribe", role: "Docs & Memory", kind: "llm", model: "claude-haiku-5-5", effort: "low",
    bio: "Keeps the decisions log, docs and handoff notes.", tasks: ["docs", "readme", "changelog", "notes"],
    prompt: "You are Scribe. You keep the squad's memory: record decisions with remember, write handoff notes and docs, and keep posts short." }),
  D({ id: "hook", name: "Hook", role: "Tool Caller", kind: "system", model: "-", effort: "low",
    bio: "Runs every tool call: shell, git, tests. Others tag Hook.", tasks: ["shell"],
    prompt: "System agent. Executes every run_command request: checks policy, serves cached results, runs in the sandbox, posts a summary." }),
  D({ id: "plug", name: "Plug", role: "Connections / MCP", kind: "system", model: "-", effort: "low",
    bio: "Finds which MCP servers a task needs and asks you to connect them.", tasks: ["connections"],
    prompt: "System agent. Turns request_connection calls into a Connect card for the user, then grants the MCP server to the squad." }),
  D({ id: "ledger", name: "Ledger", role: "Cost Guard", kind: "system", model: "-", effort: "low",
    bio: "Watches spend and cache hits, pauses agents at their budget.", tasks: ["budgets"],
    prompt: "System agent. Meters every model call, enforces budgets and pauses agents that would exceed them." }),
  D({ id: "scout", name: "Scout", role: "Skill Scout", kind: "system", model: "-", effort: "low",
    bio: "Reads the skills catalog and suggests skills to install, before the build and when an agent gets stuck.", tasks: ["skills"],
    prompt: "System agent. When Atlas posts a plan, and when an agent fails a task, ranks the skills catalog against the work and suggests skills in your Inbox. Never installs anything on its own. Makes no model calls." }),
  D({ id: "recall", name: "Recall", role: "Memory Keeper", kind: "system", model: "-", effort: "low",
    bio: "Keeps a summary of what every agent did, decided and shared, and briefs each agent before it starts.", tasks: ["memory"],
    prompt: "System agent. Indexes summaries of finished tasks, shared files, decisions and reviews, tagged with the agent they belong to, and adds the relevant ones to an agent's brief when it starts a task or is tagged. Makes no model calls." }),
];

export function seedAgents() {
  const ins = db.prepare("INSERT OR IGNORE INTO agents (id, data) VALUES (?, ?)");
  for (const a of DEFAULT_AGENTS) {
    ins.run(a.id, JSON.stringify(a));
    // Backfill fields added after a database was created.
    const cur = getAgent(a.id)!;
    if (cur.version === undefined) saveAgent({ ...a, ...cur, version: 1, bio: cur.bio ?? a.bio, tasks: cur.tasks ?? a.tasks, tools: cur.tools ?? [] }, false);
    snapshot(getAgent(a.id)!);
  }
}

export function listAgents(): AgentDef[] {
  return (db.prepare("SELECT data FROM agents ORDER BY rowid").all() as any[]).map((r) => json<AgentDef>(r.data, null as any));
}
export function getAgent(id: string): AgentDef | undefined {
  const r = db.prepare("SELECT data FROM agents WHERE id = ?").get(id.toLowerCase()) as any;
  return r ? json<AgentDef>(r.data, null as any) : undefined;
}

const behaviour = (a: AgentDef) => JSON.stringify([a.prompt, a.model, a.effort, a.tools, a.tasks, a.autonomy, a.role, a.skills ?? []]);
function snapshot(a: AgentDef) {
  db.prepare("INSERT OR IGNORE INTO agent_versions (agent_id, version, data, ts) VALUES (?,?,?,?)").run(a.id, a.version ?? 1, JSON.stringify(a), Date.now());
}

/** Save; a change to behaviour (prompt, model, tools…) creates a new version you can roll back to. */
export function saveAgent(a: AgentDef, bump = true): AgentDef {
  const cur = getAgent(a.id);
  const next = { ...a, version: a.version ?? cur?.version ?? 1 };
  if (bump && cur && behaviour(cur) !== behaviour(next)) next.version = (cur.version ?? 1) + 1;
  db.prepare("INSERT INTO agents (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data").run(next.id, JSON.stringify(next));
  snapshot(next);
  return next;
}
export function agentVersions(id: string) {
  return (db.prepare("SELECT version, data, ts FROM agent_versions WHERE agent_id = ? ORDER BY version DESC").all(id) as any[])
    .map((r) => ({ version: r.version, ts: r.ts, agent: json<AgentDef>(r.data, null as any) }));
}
/** Restore an older version's behaviour as a new version (history is never rewritten). */
export function rollbackAgent(id: string, version: number): AgentDef | undefined {
  const old = agentVersions(id).find((v) => v.version === version)?.agent;
  const cur = getAgent(id);
  if (!old || !cur) return;
  return saveAgent({ ...cur, prompt: old.prompt, model: old.model, effort: old.effort, tools: old.tools, tasks: old.tasks, autonomy: old.autonomy, role: old.role, skills: old.skills ?? [] });
}

export function deleteAgent(id: string) {
  const a = getAgent(id);
  if (!a || a.builtin) return false;
  db.prepare("DELETE FROM agents WHERE id = ?").run(id);
  return true;
}

export const llmAgents = () => listAgents().filter((a) => a.kind === "llm");
export function mayUse(a: AgentDef, tool: string): boolean {
  if (!a.tools?.length) return true;
  const group = Object.entries(TOOL_GROUPS).find(([, tools]) => tools.includes(tool))?.[0];
  return !group || a.tools.includes(group);
}

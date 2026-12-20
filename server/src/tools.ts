import fs from "node:fs";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { getAgent, llmAgents } from "./agents.js";
import { emit, parseMentions } from "./bus.js";
import { getConnection, upsertConnection } from "./connections.js";
import { db } from "./db.js";
import { createItem } from "./inbox.js";
import { onMentions, onSubtasksCreated } from "./orchestrator.js";
import { checkCommand } from "./policy.js";
import { runCommand, safePath, workspaceDir } from "./sandbox.js";
import { getTask, updateTask } from "./tasks.js";
import type { Job } from "./types.js";

type Tool = Anthropic.Beta.BetaTool;
const obj = (properties: Record<string, unknown>, required: string[]) =>
  ({ type: "object" as const, properties, required, additionalProperties: false });

/** ONE tool list for every LLM agent, in a fixed order. Tools render first in the prompt,
 *  so a shared, byte-identical list lets agents on the same model share the cached prefix.
 *  Who may use what is enforced here at execution time, not by hiding tools. */
export const TOOLS: Tool[] = [
  { name: "ask_human", description: "Ask the user a question or for a decision. Blocks only your lane until they answer. Use sparingly.",
    input_schema: obj({ question: { type: "string" }, options: { type: "array", items: { type: "string" } } }, ["question"]) },
  { name: "create_subtasks", description: "Atlas only. Split the task into subtasks and assign each to an agent id from the roster.",
    input_schema: obj({ subtasks: { type: "array", items: obj({ title: { type: "string" }, detail: { type: "string" }, agent: { type: "string" } }, ["title", "detail", "agent"]) } }, ["subtasks"]) },
  { name: "list_files", description: "List files in the squad workspace.", input_schema: obj({ path: { type: "string" } }, []) },
  { name: "post_message", description: "Post to the squad feed. Tag agents with @Name and the user with @You. Keep it short.",
    input_schema: obj({ text: { type: "string" } }, ["text"]) },
  { name: "read_file", description: "Read a file from the squad workspace.", input_schema: obj({ path: { type: "string" } }, ["path"]) },
  { name: "read_memory", description: "Read the squad's decisions log.", input_schema: obj({}, []) },
  { name: "remember", description: "Record a decision in the squad's memory so every agent follows it.", input_schema: obj({ decision: { type: "string" } }, ["decision"]) },
  { name: "request_connection", description: "Ask Plug to get an external service connected (e.g. stripe, resend, github). Plug asks the user. Blocks your lane until connected or denied.",
    input_schema: obj({ service: { type: "string" }, capability: { type: "string" }, reason: { type: "string" } }, ["service", "capability", "reason"]) },
  { name: "run_command", description: "Have Hook run a shell command in the squad workspace sandbox. Results are cached when no files changed; set fresh to bypass.",
    input_schema: obj({ command: { type: "string" }, reason: { type: "string" }, fresh: { type: "boolean" } }, ["command", "reason"]) },
  { name: "share_resource", description: "Share a workspace file with other agents.", input_schema: obj({ path: { type: "string" }, to: { type: "array", items: { type: "string" } }, note: { type: "string" } }, ["path", "to"]) },
  { name: "update_task", description: "Update your task's status and progress (0-100). Mark done when finished.",
    input_schema: obj({ status: { type: "string", enum: ["in_progress", "blocked", "done"] }, progress: { type: "number" }, note: { type: "string" } }, ["status", "progress"]) },
  { name: "write_file", description: "Create or overwrite a file in the squad workspace.", input_schema: obj({ path: { type: "string" }, content: { type: "string" } }, ["path", "content"]) },
];

export interface ToolOutcome { content: string; isError?: boolean; stop?: boolean }

export async function executeTool(job: Job, name: string, input: any): Promise<ToolOutcome> {
  const { squadId, agentId: me } = job;
  switch (name) {
    case "post_message": {
      const text = String(input.text ?? "");
      const mentions = parseMentions(text);
      emit(squadId, "post", me, { text, mentions, taskId: job.taskId });
      onMentions(squadId, me, text, mentions, job.taskId);
      return { content: "posted" };
    }
    case "create_subtasks": {
      if (me !== "atlas") return { content: "Only Atlas can create subtasks.", isError: true };
      const roster = new Set(llmAgents().map((a) => a.id));
      const subs = (input.subtasks ?? []).filter((s: any) => roster.has(String(s.agent).toLowerCase()) && s.agent !== "atlas");
      if (!subs.length) return { content: `No valid subtasks. Use agent ids from: ${[...roster].join(", ")}`, isError: true };
      const created = onSubtasksCreated(squadId, subs);
      return { content: `Created ${created.length} subtasks: ${created.map((t) => `${t.id} → ${t.agent}`).join("; ")}` };
    }
    case "update_task": {
      if (!job.taskId) return { content: "You have no task assigned in this job.", isError: true };
      const t = getTask(job.taskId);
      if (!t || t.agent !== me) return { content: "You can only update your own task.", isError: true };
      const stage = input.status === "done" ? "done" : t.agent === "sentinel" ? "verify" : "build";
      updateTask(job.taskId, { status: input.status, progress: Number(input.progress ?? t.progress), stage }, me, input.note);
      return { content: "updated" };
    }
    case "run_command": return runViaHook(job, String(input.command ?? ""), String(input.reason ?? ""), Boolean(input.fresh));
    case "read_file": {
      const f = safePath(squadId, String(input.path));
      if (!fs.existsSync(f)) return { content: `not found: ${input.path}`, isError: true };
      return { content: fs.readFileSync(f, "utf8").slice(0, 30_000) };
    }
    case "write_file": {
      const f = safePath(squadId, String(input.path));
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, String(input.content ?? ""));
      emit(squadId, "file.written", me, { path: input.path, bytes: String(input.content ?? "").length, taskId: job.taskId });
      return { content: `wrote ${input.path}` };
    }
    case "list_files": {
      const root = workspaceDir(squadId);
      const out: string[] = [];
      const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name === ".git") continue;
        const f = path.join(d, e.name); e.isDirectory() ? walk(f) : out.push(path.relative(root, f)); } };
      walk(safePath(squadId, String(input.path ?? ".")));
      return { content: out.slice(0, 500).join("\n") || "(empty)" };
    }
    case "share_resource": {
      const to = (input.to ?? []).map((s: string) => s.replace(/^@/, "").toLowerCase());
      emit(squadId, "resource.shared", me, { path: input.path, to, note: input.note ?? "" });
      onMentions(squadId, me, `Shared ${input.path}: ${input.note ?? ""}`, to, job.taskId);
      return { content: "shared" };
    }
    case "remember": {
      db.prepare("INSERT INTO memory (squad_id, text, author, ts) VALUES (?,?,?,?)").run(squadId, String(input.decision), me, Date.now());
      emit(squadId, "memory.added", me, { text: input.decision });
      return { content: "saved to squad memory" };
    }
    case "read_memory": {
      const rows = db.prepare("SELECT text, author FROM memory WHERE squad_id = ? ORDER BY id").all(squadId) as any[];
      return { content: rows.map((r) => `- ${r.text} (${r.author})`).join("\n") || "(no decisions yet)" };
    }
    case "ask_human": {
      emit(squadId, "post", me, { text: `@You ${input.question}`, mentions: ["you"], taskId: job.taskId });
      const { wait } = createItem(squadId, "question", me, String(input.question), { options: input.options ?? [], taskId: job.taskId });
      if (job.taskId) updateTask(job.taskId, { status: "blocked" }, me, "waiting on you");
      const r = await wait;
      if (job.taskId) updateTask(job.taskId, { status: "in_progress" }, me);
      return { content: r.decision === "answered" ? `User answered: ${r.response}` : `User ${r.decision} the question. ${r.response ?? ""}` };
    }
    case "request_connection": return requestViaPlug(job, input);
    default: return { content: `Unknown tool ${name}`, isError: true };
  }
}

/** Hook: policy → (ask the human) → cache → sandbox → post a summary. */
async function runViaHook(job: Job, cmd: string, reason: string, fresh: boolean): Promise<ToolOutcome> {
  const { squadId, agentId } = job;
  const pol = checkCommand(cmd);
  emit(squadId, "tool.requested", agentId, { to: "hook", command: cmd, reason, policy: pol });
  if (pol.action === "block") {
    emit(squadId, "post", "hook", { text: `Blocked \`${cmd}\` from @${getAgent(agentId)?.name}: ${pol.reason}.`, mentions: [agentId] });
    return { content: `Blocked by policy: ${pol.reason}. Find another way.`, isError: true };
  }
  if (pol.action === "ask") {
    const { wait } = createItem(squadId, "approval", agentId, `Run \`${cmd}\``, { command: cmd, reason, policyReason: pol.reason, taskId: job.taskId }, pol.risk);
    if (job.taskId) updateTask(job.taskId, { status: "blocked" }, agentId, "waiting for approval");
    const r = await wait;
    if (job.taskId) updateTask(job.taskId, { status: "in_progress" }, agentId);
    if (r.decision !== "approved") return { content: `The user denied this command. ${r.response ?? ""}`, isError: true };
  }
  emit(squadId, "tool.started", "hook", { for: agentId, command: cmd });
  const res = await runCommand(squadId, cmd, fresh);
  emit(squadId, "tool.finished", "hook", { for: agentId, command: cmd, exitCode: res.exitCode, cached: res.cached, ms: res.ms,
    preview: res.output.slice(-600) });
  return { content: `exit ${res.exitCode}${res.cached ? " (cached)" : ""}\n${res.output}`, isError: res.exitCode !== 0 };
}

/** Plug: turn a capability gap into a Connect card for the user. */
async function requestViaPlug(job: Job, input: any): Promise<ToolOutcome> {
  const { squadId, agentId } = job;
  const service = String(input.service).toLowerCase().replace(/[^a-z0-9-]/g, "");
  const existing = getConnection(service);
  if (existing?.status === "connected") return { content: `${service} is already connected; its tools are available as MCP tools.` };
  upsertConnection(service, "pending", agentId, String(input.reason));
  const who = getAgent(agentId)?.name ?? agentId;
  emit(squadId, "post", "plug", { text: `@You @${who} needs ${service} connected to ${input.capability}. ${input.reason}`, mentions: ["you", agentId], taskId: job.taskId });
  const { wait } = createItem(squadId, "connection", "plug", `Connect ${service}`,
    { service, capability: input.capability, reason: input.reason, requestedBy: agentId, taskId: job.taskId }, "medium");
  if (job.taskId) updateTask(job.taskId, { status: "blocked" }, agentId, `waiting on ${service}`);
  const r = await wait;
  if (job.taskId) updateTask(job.taskId, { status: "in_progress" }, agentId);
  if (r.decision === "approved") {
    upsertConnection(service, "connected", agentId, String(input.reason), r.data?.url, r.data?.token);
    emit(squadId, "connection.granted", "plug", { service, for: agentId });
    return { content: `${service} is connected. Its MCP tools are available from your next turn.` };
  }
  upsertConnection(service, "denied", agentId, String(input.reason));
  return { content: `The user did not connect ${service}. ${r.response ?? "Continue without it or mock it."}`, isError: true };
}

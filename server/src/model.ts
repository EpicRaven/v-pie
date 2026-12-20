import type Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";
import { anthropicClient, credentialSource } from "./providers.js";
import { getTask } from "./tasks.js";
import type { Job } from "./types.js";

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;
type Msg = Pick<Anthropic.Beta.BetaMessage, "content" | "stop_reason" | "usage">;

export interface ModelCtx { job: Job; step: number }

export async function callModel(params: Params, ctx: ModelCtx): Promise<Msg> {
  if (credentialSource() === "mock") return mock(params, ctx);
  return anthropicClient().beta.messages.create(params);
}

// ---------------------------------------------------------------------------
// Mock model: a scripted squad so the whole product runs offline, for free.
// ---------------------------------------------------------------------------
const warm = new Set<string>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const toolUse = (name: string, input: Record<string, unknown>) => ({ type: "tool_use", id: `toolu_mock_${++n}`, name, input });
const text = (t: string) => ({ type: "text", text: t, citations: null });

function pickAgent(s: string) {
  if (/\b(ui|page|screen|component|frontend|layout|design|css)\b/i.test(s)) return "pixel";
  if (/\b(docs?|documentation|readme|changelog|copy)\b/i.test(s)) return "scribe";
  return "forge";
}

async function mock(params: Params, { job, step }: ModelCtx): Promise<Msg> {
  await sleep(config.mockDelayMs);
  const prefixChars = JSON.stringify(params.system).length + JSON.stringify(params.tools).length;
  const tailChars = JSON.stringify(params.messages).length;
  const wkey = `${job.squadId}:${params.model}`;
  const first = !warm.has(wkey);
  warm.add(wkey);
  const usage = {
    input_tokens: Math.round(tailChars / 4), output_tokens: 120 + Math.round(Math.random() * 300),
    cache_creation_input_tokens: first ? Math.round(prefixChars / 4) : Math.round(tailChars / 16),
    cache_read_input_tokens: first ? 0 : Math.round(prefixChars / 4),
  } as Anthropic.Beta.BetaUsage;
  const done = (t: string): Msg => ({ content: [text(t)] as any, stop_reason: "end_turn", usage });
  const call = (name: string, input: Record<string, unknown>, say = ""): Msg =>
    ({ content: [...(say ? [text(say)] : []), toolUse(name, input)] as any, stop_reason: "tool_use", usage });

  if (job.kind === "plan") {
    if (step > 0) return done("Plan is live.");
    const brief = job.prompt.split("\n").find((l) => l.startsWith("TASK:"))?.slice(5).trim() ?? "the task";
    const parts = brief.split(/,|;|\band\b|\. /).map((s) => s.trim()).filter((s) => s.length > 3).slice(0, 4);
    const subtasks = (parts.length ? parts : [brief]).map((p) => ({ title: p[0].toUpperCase() + p.slice(1), detail: p, agent: pickAgent(p) }));
    subtasks.push({ title: "Verify the build end to end", detail: "Write and run tests for everything above", agent: "sentinel" });
    return call("create_subtasks", { subtasks }, "Breaking this down for the squad.");
  }
  if (job.kind === "wrapup") return step === 0
    ? call("post_message", { text: "All subtasks are done. Summary: the squad built, tested and documented the work. Files are in the workspace. @You please review." })
    : done("Wrapped up.");
  if (job.kind === "mention") return step === 0
    ? call("post_message", { text: `On it, thanks for the heads-up.` })
    : done("ok");

  const task = job.taskId ? getTask(job.taskId) : undefined;
  const title = task?.title ?? "task";
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32);
  const peer = job.agentId === "pixel" ? "Forge" : job.agentId === "forge" ? "Pixel" : "Forge";
  const needsService = /\b(stripe|payment|email|resend|slack)\b/i.test(title + (task?.detail ?? ""));
  const service = /email|resend/i.test(title) ? "resend" : /slack/i.test(title) ? "slack" : "stripe";
  const script: (() => Msg)[] = job.agentId === "sentinel"
    ? [
      () => call("update_task", { status: "in_progress", progress: 15, note: "writing tests" }),
      () => call("write_file", { path: `tests/${slug}.test.mjs`, content: "import assert from 'node:assert';\nassert.ok(true);\nconsole.log('1 passing');\n" }),
      () => call("run_command", { command: `node tests/${slug}.test.mjs`, reason: "run the new test" }),
      () => call("run_command", { command: "ls -R", reason: "check what the squad produced" }),
      () => call("post_message", { text: `Tests pass. @${peer} nice work.` }),
      () => call("update_task", { status: "done", progress: 100 }),
      () => done("Verified."),
    ]
    : [
      () => call("update_task", { status: "in_progress", progress: 10 }),
      () => call("post_message", { text: `Starting “${title}”. @${peer} I'll share the contract when it's ready.` }),
      () => call("write_file", { path: `src/${slug}.md`, content: `# ${title}\n\nImplementation notes for ${title}.\n` }),
      () => call("update_task", { status: "in_progress", progress: 45 }),
      () => needsService ? call("request_connection", { service, capability: `use the ${service} API`, reason: `Needed for “${title}”.` })
                         : call("run_command", { command: "ls src", reason: "check files" }),
      () => call("share_resource", { path: `src/${slug}.md`, to: [peer.toLowerCase()], note: "contract / notes" }),
      () => call("update_task", { status: "in_progress", progress: 80 }),
      () => call("update_task", { status: "done", progress: 100, note: "done" }),
      () => done(`Finished ${title}.`),
    ];
  return (script[step] ?? script[script.length - 1])();
}

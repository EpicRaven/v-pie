import type Anthropic from "@anthropic-ai/sdk";
import { getAgent, llmAgents } from "./agents.js";
import { config } from "./config.js";
import { db } from "./db.js";
import { getInstalled } from "./skills.js";
import { anthropicClient, compatClient, credentialSource, hasAnthropic, routeFor, type RemoteRoute } from "./providers.js";
import { callOpenAI } from "./openai-adapter.js";
import { getTask } from "./tasks.js";
import type { Job } from "./types.js";

type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;
type Msg = Pick<Anthropic.Beta.BetaMessage, "content" | "stop_reason" | "usage">;

export interface ModelCtx { job: Job; step: number }

/** Tests only: the next model call throws this error once. */
export const testHooks: { failNext: unknown } = { failNext: null };

export async function callModel(params: Params, ctx: ModelCtx): Promise<Msg> {
  if (testHooks.failNext) { const e = testHooks.failNext; testHooks.failNext = null; throw e; }
  if (credentialSource() === "mock") return mock(params, ctx);
  const r = routeFor(params.model);
  if (r.kind !== "anthropic") return callRemote(params, r);
  if (!hasAnthropic()) throw new Error(`This agent uses ${params.model}, but no Anthropic key is set. Add one in Models & Keys, or pick a model from another provider for this agent.`);
  return anthropicClient().beta.messages.create(params);
}

/** A model on another provider (exported for tests). */
export async function callRemote(params: Params, r: RemoteRoute): Promise<Msg> {
  if (r.kind === "openai") return callOpenAI(params, r);
  {
    // Plain Messages API: no betas, fallbacks, effort or MCP; gateways often reject unknown fields.
    const { betas, fallbacks, output_config, mcp_servers, cache_control, ...rest } = params as any;
    return compatClient(r).messages.create({ ...rest, model: r.model, tools: (rest.tools ?? []).filter((t: any) => t.input_schema) }) as any;
  }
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
  // Custom agents first: match the kinds of work they claim.
  const words = s.toLowerCase();
  const custom = llmAgents().find((a) => !a.builtin && (a.tasks ?? []).some((t) => t.length > 2 && words.includes(t.toLowerCase())));
  if (custom) return custom.id;
  if (/\b(ui|page|screen|component|frontend|layout|design|css|landing)\b/i.test(s)) return "pixel";
  if (/\b(docs?|documentation|readme|changelog|copy)\b/i.test(s)) return "scribe";
  return "forge";
}

/** A small SVG "screenshot" Pixel shares in the feed (the mock can't run a browser). */
const previewSvg = (title: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="260" viewBox="0 0 390 260">
<rect width="390" height="260" rx="14" fill="#F8FAFC"/><rect x="0" y="0" width="390" height="34" rx="14" fill="#EEF2FF"/>
<circle cx="18" cy="17" r="5" fill="#C7D2FE"/><circle cx="34" cy="17" r="5" fill="#C7D2FE"/><circle cx="50" cy="17" r="5" fill="#C7D2FE"/>
<text x="24" y="70" font-family="Inter,system-ui,sans-serif" font-size="17" font-weight="700" fill="#18181B">${title.replace(/[<&>]/g, "").slice(0, 34)}</text>
<rect x="24" y="86" width="230" height="9" rx="4" fill="#E4E4E7"/><rect x="24" y="103" width="180" height="9" rx="4" fill="#E4E4E7"/>
<rect x="24" y="132" width="104" height="72" rx="10" fill="#fff" stroke="#E4E4E7"/><rect x="143" y="132" width="104" height="72" rx="10" fill="#fff" stroke="#E4E4E7"/>
<rect x="262" y="132" width="104" height="72" rx="10" fill="#fff" stroke="#E4E4E7"/><rect x="24" y="218" width="116" height="28" rx="8" fill="#4F46E5"/>
<text x="44" y="237" font-family="Inter,system-ui,sans-serif" font-size="12" font-weight="600" fill="#fff">Get started</text></svg>`;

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
    : done("");
  if (job.kind === "mention") {
    const from = job.prompt.split("\n")[1]?.split(":")[0] ?? "";
    return step === 0
      ? call("post_message", { text: from && from !== "You" ? `Thanks @${from}, I'll pick that up in my next pass.` : "Got it, on it." })
      : done("");
  }

  const task = job.taskId ? getTask(job.taskId) : undefined;
  const skills = (getAgent(job.agentId)?.skills ?? []).map((id) => getInstalled(id)).filter(Boolean);
  const pre: (() => Msg)[] = skills.length ? [() => call("use_skill", { name: skills[0]!.name }, `Loading my ${skills[0]!.name} skill first.`)] : [];
  const title = task?.title ?? "task";
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32);
  const peer = job.agentId === "pixel" ? "Forge" : job.agentId === "forge" ? "Pixel" : "Forge";
  const needsService = /\b(stripe|payment|email|resend|slack)\b/i.test(title + (task?.detail ?? ""));
  const service = /email|resend/i.test(title) ? "resend" : /slack/i.test(title) ? "slack" : "stripe";
  const written = db.prepare("SELECT path, author FROM files WHERE squad_id = ? AND author != 'sentinel' ORDER BY id LIMIT 1").get(job.squadId) as any;
  const owner = written ? getAgent(written.author)?.name ?? "Forge" : "Forge";
  const script: (() => Msg)[] = [...pre, ...(job.agentId === "sentinel"
    ? [
      () => call("update_task", { status: "in_progress", progress: 15, note: "writing tests" }),
      () => call("write_file", { path: `tests/${slug}.test.mjs`, content: "import assert from 'node:assert';\nassert.ok(true);\nconsole.log('1 passing');\n" }),
      () => call("run_command", { command: `node tests/${slug}.test.mjs`, reason: "run the new test" }),
      () => call("run_command", { command: "ls -R", reason: "check what the squad produced" }),
      () => written ? call("review_comment", { path: written.path, line: 3, text: "Add an example request and the error cases here before this ships." })
                    : call("post_message", { text: "Nothing to review yet." }),
      () => call("remember", { title: "Test every endpoint", decision: "Every new endpoint ships with at least one test that runs in CI.", scope: "workspace" }),
      () => call("post_message", { text: `Tests pass. @${owner} I left one review comment on ${written?.path ?? "the docs"}.` }),
      () => call("update_task", { status: "done", progress: 100 }),
      () => done(""),
    ]
    : job.agentId === "scribe" ? [
      () => call("update_task", { status: "in_progress", progress: 20 }),
      () => call("read_memory", {}),
      () => call("write_file", { path: `docs/${slug}.md`, content: `# ${title}\n\nWhat the squad built, how to run it, and the decisions behind it.\n\n## Usage\n\nSee the README.\n` }),
      () => call("remember", { decision: `Docs live in docs/ and are updated in the same task as the code.`, title: "Docs next to code" }),
      () => call("share_resource", { path: `docs/${slug}.md`, to: ["atlas"], note: "docs ready" }),
      () => call("update_task", { status: "done", progress: 100 }),
      () => done(""),
    ] : [
      () => call("update_task", { status: "in_progress", progress: 10 }),
      () => call("post_message", { text: `Starting “${title}”. @${peer} I'll share the contract when it's ready.` }),
      () => call("write_file", { path: `src/${slug}.md`, content: `# ${title}\n\nImplementation notes for ${title}.\n` }),
      () => call("update_task", { status: "in_progress", progress: 45 }),
      () => needsService ? call("request_connection", { service, capability: `use the ${service} API`, reason: `Needed for “${title}”.` })
                         : call("run_command", { command: "ls src", reason: "check files" }),
      () => call("share_resource", { path: `src/${slug}.md`, to: [peer.toLowerCase()], note: "contract / notes" }),
      ...(job.agentId === "pixel" ? [
        () => call("write_file", { path: `previews/${slug}.svg`, content: previewSvg(title) }),
        () => call("share_resource", { path: `previews/${slug}.svg`, to: ["sentinel", "forge"], note: "first pass of the layout, check spacing on mobile" }),
      ] : []),
      () => call("update_task", { status: "in_progress", progress: 80 }),
      () => call("update_task", { status: "done", progress: 100, note: "done" }),
      () => done(""),
    ])];
  return (script[step] ?? script[script.length - 1])();
}

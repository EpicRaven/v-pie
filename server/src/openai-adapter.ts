import type Anthropic from "@anthropic-ai/sdk";
import { modelMeta, type RemoteRoute } from "./providers.js";
import { netFetch } from "./net.js";

/** Runs one agent turn on an OpenAI-compatible Chat Completions API.
 *  The agent loop speaks the Anthropic Messages shape; this translates the request (system, tool
 *  definitions, tool_use / tool_result history) and the reply (tool_calls, finish_reason, usage) both ways.
 *  Anthropic-only features (MCP connector, server-side fallback, effort, cache_control) are dropped. */
type Params = Anthropic.Beta.MessageCreateParamsNonStreaming;
type Msg = Pick<Anthropic.Beta.BetaMessage, "content" | "stop_reason" | "usage">;

export class ProviderError extends Error {
  constructor(public status: number, message: string, public headers: Headers, public error: unknown) { super(message); }
}

const textOf = (c: unknown): string => typeof c === "string" ? c
  : Array.isArray(c) ? c.map((b: any) => b.type === "text" ? b.text : b.type === "tool_result" ? textOf(b.content) : "").filter(Boolean).join("\n") : "";

export function toOpenAI(params: Params, model: string, tokensParam: string) {
  const messages: any[] = [];
  const sys = Array.isArray(params.system) ? params.system.map((b: any) => b.text).join("\n\n") : params.system;
  if (sys) messages.push({ role: "system", content: sys });
  for (const m of params.messages) {
    if (typeof m.content === "string") { messages.push({ role: m.role, content: m.content }); continue; }
    const blocks = m.content as any[];
    if (m.role === "assistant") {
      const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      const calls = blocks.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
      messages.push({ role: "assistant", content: text || (calls.length ? null : ""), ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      // Tool results become role:"tool" messages (they must directly follow the assistant turn); other text after them.
      for (const b of blocks.filter((b) => b.type === "tool_result"))
        messages.push({ role: "tool", tool_call_id: b.tool_use_id, content: (b.is_error ? "ERROR: " : "") + (textOf(b.content) || "(empty)") });
      const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      if (text) messages.push({ role: "user", content: text });
    }
  }
  const tools = (params.tools ?? []).filter((t: any) => t.name && t.input_schema)
    .map((t: any) => ({ type: "function", function: { name: t.name, description: t.description ?? "", parameters: t.input_schema } }));
  return { model, messages, ...(tools.length ? { tools, tool_choice: "auto" } : {}), [tokensParam]: params.max_tokens };
}

export function fromOpenAI(body: any): Msg {
  const choice = body.choices?.[0] ?? {};
  const msg = choice.message ?? {};
  const content: any[] = [];
  const text = typeof msg.content === "string" ? msg.content : Array.isArray(msg.content) ? msg.content.map((p: any) => p.text ?? "").join("") : "";
  if (text.trim()) content.push({ type: "text", text, citations: null });
  for (const c of msg.tool_calls ?? []) {
    let input: unknown = {};
    try { input = c.function?.arguments ? JSON.parse(c.function.arguments) : {}; }
    catch { input = { _invalid_json: String(c.function?.arguments).slice(0, 2000) }; }
    content.push({ type: "tool_use", id: c.id || `call_${Math.random().toString(36).slice(2, 10)}`, name: c.function?.name ?? "", input });
  }
  const fr = choice.finish_reason;
  const hasCalls = content.some((b) => b.type === "tool_use");
  const stop_reason = hasCalls ? "tool_use" : fr === "length" ? "max_tokens" : fr === "content_filter" ? "refusal" : "end_turn";
  const u = body.usage ?? {};
  const cached = u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens ?? 0;
  const usage = { input_tokens: Math.max(0, (u.prompt_tokens ?? 0) - cached), output_tokens: u.completion_tokens ?? 0,
    cache_read_input_tokens: cached, cache_creation_input_tokens: 0 } as Anthropic.Beta.BetaUsage;
  return { content, stop_reason: stop_reason as any, usage };
}

/** Models that refused a reasoning-effort field once; we stop sending it to them until restart. */
const noEffort = new Set<string>();
/** The agent's effort as an OpenAI-style reasoning effort. Claude's xhigh/max have no equivalent, so they become "high". */
export function effortFields(params: Params, r: RemoteRoute): Record<string, unknown> {
  const e = (params as any).output_config?.effort as string | undefined;
  const ref = `${r.provider.id}:${r.model}`;
  if (!e || noEffort.has(ref) || modelMeta(ref).reasoning === false) return {};
  const level = e === "low" || e === "medium" ? e : "high";
  return r.provider.preset === "openrouter" ? { reasoning: { effort: level } } : { reasoning_effort: level };
}

export async function callOpenAI(params: Params, r: RemoteRoute): Promise<Msg> {
  const send = (extra: Record<string, unknown>) => netFetch(`${r.provider.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(r.key ? { authorization: `Bearer ${r.key}`, "api-key": r.key } : {}),
      ...(r.provider.preset === "openrouter" ? { "x-title": "V-Pie" } : {}) },
    body: JSON.stringify({ ...toOpenAI(params, r.model, r.tokensParam), ...extra }),
  }, { timeoutMs: 10 * 60_000, retries: 3 });
  const extra = effortFields(params, r);
  let res = await send(extra);
  let body: any = await res.json().catch(() => ({}));
  // A model that doesn't take a reasoning effort says so with a 400/422: drop the field and ask again.
  if ((res.status === 400 || res.status === 422) && Object.keys(extra).length && /reason|effort|unrecogni[sz]ed|unknown|not supported|extra/i.test(JSON.stringify(body))) {
    noEffort.add(`${r.provider.id}:${r.model}`);
    res = await send({}); body = await res.json().catch(() => ({}));
  }
  if (!res.ok) {
    const m = body?.error?.message ?? body?.message ?? (typeof body?.error === "string" ? body.error : res.statusText);
    throw new ProviderError(res.status, `${r.provider.label} ${res.status}: ${m}`, res.headers, body);
  }
  return fromOpenAI(body);
}

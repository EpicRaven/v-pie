import { config } from "./config.js";
import { claudeUsable } from "./providers.js";
import { audit, getSetting, setSetting } from "./settings.js";
import type { AgentDef } from "./types.js";

/** Cost mode: one switch for how much a squad may spend to finish a task.
 *  It changes models, effort, parallelism and loop limits at call time; your agents' saved settings stay as they are.
 *  - economy:  Haiku for builders, Sonnet at low effort for Atlas, 2 agents at a time, shorter loops, smaller file reads
 *  - balanced: each agent's own model and effort (the defaults: Opus plans, Sonnet builds, Haiku writes docs)
 *  - quality:  each agent's own model at one effort level higher, longer loops */
export type CostMode = "economy" | "balanced" | "quality";
export const costMode = (): CostMode => getSetting<CostMode>("costMode", "balanced");
export function setCostMode(m: CostMode) {
  if (!["economy", "balanced", "quality"].includes(m)) return costMode();
  const prev = costMode();
  setSetting("costMode", m);
  if (prev !== m) audit("cost.mode", "you", { from: prev, to: m });
  return m;
}

const UP: Record<string, string> = { low: "medium", medium: "high", high: "xhigh", xhigh: "xhigh", max: "max" };

/** The model and effort this agent runs with under the current mode. */
export function effective(agent: AgentDef): { model: string; effort: string; maxTokens: number } {
  const m = costMode();
  // Custom models picked by you (non-Anthropic ids, or models you set) are only adjusted in effort.
  // (Only when Claude is available: someone running on other providers keeps their models.)
  const builtin = agent.builtin && agent.model.startsWith("claude-") && claudeUsable();
  if (m === "economy") {
    const model = !builtin ? agent.model : agent.id === "atlas" ? "claude-sonnet-5-5" : "claude-haiku-5-5";
    return { model, effort: "low", maxTokens: 8000 };
  }
  if (m === "quality") return { model: agent.model, effort: UP[agent.effort] ?? agent.effort, maxTokens: 32000 };
  return { model: agent.model, effort: agent.effort, maxTokens: 16000 };
}

export const limits = () => {
  const m = costMode();
  return {
    maxParallel: m === "economy" ? Math.min(2, config.maxParallelAgents) : config.maxParallelAgents,
    maxIterations: m === "economy" ? 15 : m === "quality" ? 45 : config.maxIterations,
    maxMentionJobs: m === "economy" ? 3 : config.maxMentionJobs,
    readFileChars: m === "economy" ? 12_000 : 30_000,
  };
};

export const COST_MODES = [
  { id: "economy", label: "Economy", hint: "Haiku builds, Sonnet plans at low effort, 2 agents at a time, shorter loops. Often 5-15x cheaper; best for small, well-defined tasks." },
  { id: "balanced", label: "Balanced", hint: "Each agent's own model and effort: Opus plans, Sonnet builds and tests, Haiku writes docs." },
  { id: "quality", label: "Max quality", hint: "Same models, one effort level higher and longer loops, for hard or open-ended work." },
];

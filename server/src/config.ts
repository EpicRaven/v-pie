import fs from "node:fs";
import path from "node:path";

const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  port: num(process.env.PORT, 4000),
  dbPath: path.resolve(process.env.DB_PATH ?? "./data/vpie.db"),
  workspacesDir: path.resolve(process.env.WORKSPACES_DIR ?? "./data/workspaces"),
  dailyBudgetUsd: num(process.env.DAILY_BUDGET_USD, 20),
  taskBudgetUsd: num(process.env.TASK_BUDGET_USD, 2),
  maxParallelAgents: num(process.env.MAX_PARALLEL_AGENTS, 4),
  sandbox: (process.env.SANDBOX ?? "local") as "local" | "docker",
  /** Force mock mode even if a key exists (used by tests). */
  forceMock: process.env.VPIE_MOCK === "1",
  /** Use env / `ant auth login` credentials even when ANTHROPIC_API_KEY is unset. */
  forceLive: process.env.VPIE_LIVE === "1",
  /** Max model calls per agent job before it must stop and report. */
  maxIterations: 30,
  /** Agent-to-agent mention jobs allowed per squad (stops chatter loops). */
  maxMentionJobs: 8,
  mockDelayMs: num(process.env.MOCK_DELAY_MS, 700),
};

/** App version: baked in by the .deb build (esbuild --define), else read from the repo's package.json. */
export const VERSION: string = process.env.VPIE_BUILD_VERSION ?? (() => {
  try { return JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8")).version ?? "dev"; } catch { return "dev"; }
})();

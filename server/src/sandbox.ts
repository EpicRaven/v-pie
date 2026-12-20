import crypto from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";
import { db } from "./db.js";

export function workspaceDir(squadId: string) {
  const dir = path.join(config.workspacesDir, squadId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Resolve a path inside the workspace; refuse anything that escapes it. */
export function safePath(squadId: string, p: string) {
  const root = workspaceDir(squadId);
  const full = path.resolve(root, p.replace(/^\/+/, ""));
  if (full !== root && !full.startsWith(root + path.sep)) throw new Error(`path escapes the workspace: ${p}`);
  return full;
}

/** Cheap fingerprint of the workspace: if no file changed, a re-run returns the cached result. */
function treeHash(dir: string): string {
  const h = crypto.createHash("sha256");
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name === "node_modules" || e.name === ".git") continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else { const s = fs.statSync(f); h.update(`${f}:${s.size}:${s.mtimeMs}`); }
    }
  };
  walk(dir);
  return h.digest("hex");
}

export interface ExecResult { output: string; exitCode: number; cached: boolean; ms: number }

export async function runCommand(squadId: string, cmd: string, fresh = false): Promise<ExecResult> {
  const dir = workspaceDir(squadId);
  const key = crypto.createHash("sha256").update(`${squadId}\n${cmd}\n${treeHash(dir)}`).digest("hex");
  if (!fresh) {
    const hit = db.prepare("SELECT output, exit_code FROM tool_cache WHERE key = ?").get(key) as any;
    if (hit) return { output: hit.output, exitCode: hit.exit_code, cached: true, ms: 0 };
  }
  const t0 = Date.now();
  const [bin, args] = config.sandbox === "docker"
    ? ["docker", ["run", "--rm", "--network", "none", "--memory", "1g", "--cpus", "1", "-v", `${dir}:/w`, "-w", "/w", "node:22-slim", "sh", "-c", cmd]]
    : ["bash", ["-c", cmd]];
  const res = await new Promise<{ output: string; exitCode: number }>((resolve) => {
    const p = spawn(bin, args as string[], { cwd: dir, env: { PATH: process.env.PATH ?? "", HOME: dir }, timeout: 120_000 });
    let out = "";
    const add = (b: Buffer) => { if (out.length < 20_000) out += b.toString(); };
    p.stdout.on("data", add); p.stderr.on("data", add);
    p.on("close", (code) => resolve({ output: out, exitCode: code ?? 1 }));
    p.on("error", (e) => resolve({ output: String(e), exitCode: 1 }));
  });
  const output = res.output.length > 8000 ? res.output.slice(0, 4000) + "\n…[truncated]…\n" + res.output.slice(-3500) : res.output;
  db.prepare("INSERT OR REPLACE INTO tool_cache (key, output, exit_code, ts) VALUES (?,?,?,?)").run(key, output, res.exitCode, Date.now());
  return { output, exitCode: res.exitCode, cached: false, ms: Date.now() - t0 };
}

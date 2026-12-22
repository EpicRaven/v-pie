import { zip } from "./zip.js";
import { workspaceDir } from "./sandbox.js";
import fs from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { agentVersions, deleteAgent, getAgent, listAgents, rollbackAgent, saveAgent, TOOL_GROUPS } from "./agents.js";
import { deleteMachine, listMachines, probeMachine, saveMachine, trustMachine, updateMachine, type MachineInput, type MachineMode } from "./machines.js";
import { deleteAutomation, draftFromText, fire, getAutomation, listAutomations, saveAutomation, setEnabled } from "./automations.js";
import { emit, parseMentions, recentEvents } from "./bus.js";
import { listCheckpoints, restore } from "./checkpoints.js";
import { config } from "./config.js";
import { listConnections, setAccess, upsertConnection } from "./connections.js";
import { bestRemoteFor, getMcp, loadMcpCatalog, mcpCategories, searchMcp, SOURCES } from "./mcp-catalog.js";
import { callbackPage, finishAuth, startAuth } from "./oauth.js";
import { db, json } from "./db.js";
import { deleteCase, evalSummary, runEvals, saveCase } from "./evals.js";
import { addComment, changedFiles, fileDiff, listComments, listWorkspace, resolveComment, reviewChecks } from "./files.js";
import { addMemory, deleteMemory, listMemory, memoryScopes, updateMemory } from "./memory.js";
import { deleteSquad, restartSquad, retryTask, stopAgent, stopSquad, onMentions, setPaused } from "./orchestrator.js";
import { busyIn, pausedIn, setAgentPaused } from "./loop.js";
import { appearance, deleteCustomTheme, reactionOk, resetAvatar, resetPersona, saveAvatar, saveCustomTheme, savePersona, saveProfile, saveTheme } from "./appearance.js";
import { credentialSource, listKeys, listModels } from "./providers.js";
import { safePath } from "./sandbox.js";
import { categories, getInstalled, installSkill, listInstalled, previewSkill, refreshCatalog, searchCatalog, uninstallSkill } from "./skills.js";
import { recheckSuggestions } from "./scout.js";
import { COST_MODES, costMode, limits, setCostMode, type CostMode } from "./cost.js";
import { recallIndex } from "./recall.js";
import { endHold, holdInfo, setPauseAtPct } from "./hold.js";
import { reapplyPolicies } from "./reapply.js";
import { audit, budgets, policies, POLICY_CATEGORIES, setBudgets, setPolicies, SYSTEM } from "./settings.js";
import { netFetch } from "./net.js";

const MIME: Record<string, string> = { ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".gif": "image/gif", ".webp": "image/webp", ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".pdf": "application/pdf" };

const AUDIT_TYPES = ["squad.deleted", "squad.stopped", "hold.started", "hold.ended", "inbox.resolved", "tool.blocked", "policy.changed", "budget.changed", "connection.connected", "connection.denied", "connection.removed",
  "connection.access", "cost.mode", "connection.oauth", "connection.refresh_failed", "key.added", "key.removed", "review.approved", "review.changes", "checkpoint.restored", "automation.saved", "automation.deleted", "machine.added", "machine.updated", "machine.removed", "machine.trusted", "machine.exec",
  "automation.fired", "skill.installed", "skill.removed", "squad.paused", "squad.resumed", "agent.saved", "agent.rollback", "agent.deleted", "memory.accepted"];

/** Popular remote MCP servers Plug can suggest. You paste the server URL from the provider's docs. */
const CATALOG = [
  { name: "github", title: "GitHub", use: "repos, issues and pull requests" },
  { name: "stripe", title: "Stripe", use: "payments, customers, webhooks" },
  { name: "slack", title: "Slack", use: "post build updates to a channel" },
  { name: "sentry", title: "Sentry", use: "catch production errors" },
  { name: "linear", title: "Linear", use: "issues and project tracking" },
  { name: "notion", title: "Notion", use: "docs and specs" },
  { name: "figma", title: "Figma", use: "read designs for Pixel" },
  { name: "cloudflare", title: "Cloudflare", use: "deploy previews and DNS" },
  { name: "resend", title: "Resend", use: "transactional email" },
  { name: "supabase", title: "Supabase", use: "Postgres database and auth" },
];

export function trace(squadId: string) {
  const events = recentEvents(squadId, 5000);
  const spans: { agent: string; kind: "model" | "tool" | "wait" | "hook"; start: number; end: number; label: string; cached?: boolean; error?: boolean }[] = [];
  const steps: any[] = [];
  const toolStart = new Map<string, any>(), hookStart = new Map<string, any>(), waitStart = new Map<string, any>();
  for (const e of events) {
    const d = e.data as any;
    if (e.type === "model.call") {
      const u = d.usage ?? {};
      const inTok = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
      spans.push({ agent: e.actor, kind: "model", start: e.ts - (d.ms ?? 0), end: e.ts, label: d.said || `step ${d.step ?? ""}`, cached: (u.cache_read_input_tokens ?? 0) > 0 });
      steps.push({ id: e.id, ts: e.ts, agent: e.actor, kind: "model", label: d.said || `${d.stop === "tool_use" ? "Decides next tool call" : "Replies"}`,
        what: d.model, inTok, cached: u.cache_read_input_tokens ?? 0, outTok: u.output_tokens ?? 0, cost: d.cost ?? 0, ms: d.ms ?? null,
        status: d.stop === "refusal" ? "refused" : "ok", detail: { usage: u, stop: d.stop, taskId: d.taskId } });
    } else if (e.type === "tool.call") toolStart.set(`${e.actor}:${d.step}:${d.name}`, e);
    else if (e.type === "tool.result") {
      const s = toolStart.get(`${e.actor}:${d.step}:${d.name}`);
      const start = s ? s.ts : e.ts - (d.ms ?? 0);
      spans.push({ agent: e.actor, kind: "tool", start, end: e.ts, label: d.name, error: d.error });
      steps.push({ id: e.id, ts: e.ts, agent: e.actor, kind: "tool", label: d.name === "run_command" ? `→ Hook: ${s?.data?.input?.command ?? ""}` : d.name,
        what: d.name, inTok: null, cached: null, outTok: null, cost: 0, ms: d.ms ?? null, status: d.error ? "error" : "ok",
        detail: { input: s?.data?.input ?? null, output: d.output } });
    } else if (e.type === "tool.started") hookStart.set(`${d.for}:${d.command}`, e);
    else if (e.type === "tool.finished") {
      const s = hookStart.get(`${d.for}:${d.command}`);
      spans.push({ agent: "hook", kind: "hook", start: s ? s.ts : e.ts - (d.ms ?? 0), end: Math.max(e.ts, (s?.ts ?? e.ts) + 1), label: d.command, cached: d.cached, error: d.exitCode !== 0 });
      if (d.cached) steps.push({ id: e.id, ts: e.ts, agent: "hook", kind: "tool", label: `Cache hit: ${d.command}`, what: "run_command", inTok: null, cached: null, outTok: null, cost: 0, ms: 0, status: "cache", detail: { output: d.preview } });
    } else if (e.type === "tool.blocked") steps.push({ id: e.id, ts: e.ts, agent: "hook", kind: "tool", label: `Blocked: ${d.command}`, what: "policy", inTok: null, cached: null, outTok: null, cost: 0, ms: 0, status: "blocked", detail: { reason: d.reason } });
    else if (e.type === "inbox.created") {
      const it = d.item;
      waitStart.set(it.id, { ts: e.ts, agent: it.detail?.requestedBy ?? it.agent, label: it.title });
    } else if (e.type === "inbox.resolved") {
      const w = waitStart.get(d.id);
      if (w) { spans.push({ agent: w.agent, kind: "wait", start: w.ts, end: e.ts, label: `waiting · ${w.label}` }); waitStart.delete(d.id); }
    }
  }
  const now = Date.now();
  for (const w of waitStart.values()) spans.push({ agent: w.agent, kind: "wait", start: w.ts, end: now, label: `waiting · ${w.label}` });
  const start = events[0]?.ts ?? now, end = Math.max(now, ...spans.map((s) => s.end));
  const squad = db.prepare("SELECT * FROM squads WHERE id = ?").get(squadId) as any;
  return { squad, start, end: squad?.status === "done" ? Math.max(...spans.map((s) => s.end), events.at(-1)?.ts ?? now) : end,
    spans, steps, checkpoints: listCheckpoints(squadId),
    cost: (db.prepare("SELECT COALESCE(SUM(cost),0) c FROM usage WHERE squad_id = ?").get(squadId) as any).c };
}

export function agentStats() {
  const counts = db.prepare(`SELECT actor, type, COUNT(*) n FROM events WHERE type IN ('post','tool.call','resource.shared','tool.finished') GROUP BY actor, type`).all() as any[];
  const errors = db.prepare(`SELECT actor, COUNT(*) n FROM events WHERE type = 'tool.result' AND json_extract(data,'$.error') = 1 GROUP BY actor`).all() as any[];
  const hookFail = (db.prepare(`SELECT COUNT(*) n FROM events WHERE type = 'tool.finished' AND json_extract(data,'$.exitCode') != 0`).get() as any).n;
  const hookCached = (db.prepare(`SELECT COUNT(*) n FROM events WHERE type = 'tool.finished' AND json_extract(data,'$.cached') = 1`).get() as any).n;
  const tagged = db.prepare(`SELECT j.value m, COUNT(*) n FROM events e, json_each(json_extract(e.data,'$.mentions')) j WHERE e.type = 'post' GROUP BY m`).all() as any[];
  const talks = db.prepare(`SELECT e.actor a, j.value m, COUNT(*) n FROM events e, json_each(json_extract(e.data,'$.mentions')) j WHERE e.type = 'post' GROUP BY e.actor, m ORDER BY n DESC`).all() as any[];
  const usage = db.prepare(`SELECT agent, COUNT(*) calls, SUM(CASE WHEN cache_read > 0 THEN 1 ELSE 0 END) hits, SUM(cost) cost FROM usage GROUP BY agent`).all() as any[];
  const squads = db.prepare(`SELECT actor, COUNT(DISTINCT squad_id) n FROM events WHERE squad_id != '${SYSTEM}' GROUP BY actor`).all() as any[];
  const week = Date.now() - 7 * 86_400_000;
  const taggedWeek = db.prepare(`SELECT j.value m, COUNT(*) n FROM events e, json_each(json_extract(e.data,'$.mentions')) j WHERE e.type = 'post' AND e.ts >= ? GROUP BY m ORDER BY n DESC`).all(week) as any[];
  const get = (rows: any[], k: string, a: string, f = "n") => rows.find((r) => r[k] === a)?.[f] ?? 0;
  return Object.fromEntries(listAgents().map((a) => {
    const c = (t: string) => counts.find((r) => r.actor === a.id && r.type === t)?.n ?? 0;
    const toolCalls = a.id === "hook" ? c("tool.finished") : c("tool.call");
    const errs = a.id === "hook" ? hookFail : get(errors, "actor", a.id);
    return [a.id, {
      posts: c("post"), shared: c("resource.shared"), toolCalls, success: toolCalls ? 1 - errs / toolCalls : null,
      modelCalls: get(usage, "agent", a.id, "calls"), cacheHits: a.id === "hook" ? hookCached : get(usage, "agent", a.id, "hits"),
      cost: get(usage, "agent", a.id, "cost"), tagged: get(tagged, "m", a.id), squads: get(squads, "actor", a.id),
      mostTagged: taggedWeek.filter((r) => r.m !== "you")[0]?.m === a.id,
      talksTo: talks.filter((r) => r.a === a.id && r.m !== a.id).slice(0, 5).map((r) => r.m),
    }];
  }));
}

export function registerRoutes(app: FastifyInstance) {
  // ---------- squads: pause, trace, review, preview, uploads ----------
  // ---------- profile, portraits, theme ----------
  app.get("/api/appearance", async () => appearance());
  app.put<{ Body: { name?: string; title?: string } }>("/api/appearance/profile", async (req) => saveProfile(req.body ?? {}));
  app.put<{ Body: { theme: unknown } }>("/api/appearance/theme", async (req, reply) => {
    try { saveTheme(req.body?.theme ?? null); return { ok: true }; } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });
  app.post<{ Body: { theme: unknown } }>("/api/appearance/themes", async (req, reply) => {
    try { return { ok: true, name: saveCustomTheme(req.body?.theme) }; } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });
  app.delete<{ Params: { name: string } }>("/api/appearance/themes/:name", async (req) => { deleteCustomTheme(req.params.name); return { ok: true }; });
  app.put<{ Params: { id: string }; Body: { traits: unknown } }>("/api/avatars/:id", async (req, reply) => {
    try { saveAvatar(req.params.id, req.body?.traits); return { ok: true }; } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });
  app.put<{ Params: { id: string }; Body: { mood?: string; emoji?: string; signature?: string } }>("/api/personas/:id", async (req, reply) => {
    try { return savePersona(req.params.id, (req.body ?? {}) as any); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });
  app.delete<{ Params: { id: string } }>("/api/personas/:id", async (req) => { resetPersona(req.params.id); return { ok: true }; });
  app.post<{ Params: { id: string }; Body: { emoji: string } }>("/api/events/:id/react", async (req, reply) => {
    const ev = db.prepare("SELECT squad_id FROM events WHERE id = ?").get(Number(req.params.id)) as { squad_id: string } | undefined;
    if (!ev) return reply.code(404).send({ error: "no such post" });
    const emoji = String(req.body?.emoji ?? "").trim();
    if (!reactionOk(emoji)) return reply.code(400).send({ error: "react with an emoji" });
    emit(ev.squad_id, "reaction", "you", { to: Number(req.params.id), emoji });
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>("/api/avatars/:id", async (req) => { resetAvatar(req.params.id); return { ok: true }; });

  app.delete<{ Params: { id: string } }>("/api/squads/:id", async (req, reply) => {
    const sq = deleteSquad(req.params.id);
    return sq ? { ok: true, title: sq.title } : reply.code(404).send({ error: "no such task" });
  });
  app.post<{ Params: { id: string } }>("/api/squads/:id/stop", async (req, reply) => {
    const sq = stopSquad(req.params.id);
    return sq ? { ok: true, status: sq.status } : reply.code(404).send({ error: "no such task" });
  });
  app.post<{ Params: { id: string } }>("/api/squads/:id/restart", async (req, reply) => {
    const r = restartSquad(req.params.id);
    return r ?? reply.code(409).send({ error: "only a stopped task can be restarted" });
  });
  app.post<{ Params: { id: string } }>("/api/tasks/:id/retry", async (req, reply) => {
    const t = retryTask(req.params.id);
    return t ? { ok: true, task: t } : reply.code(409).send({ error: "only a failed or blocked subtask can be retried" });
  });
  app.post<{ Params: { id: string }; Body: { paused: boolean } }>("/api/squads/:id/pause", async (req) => { setPaused(req.params.id, !!req.body?.paused); return { ok: true }; });
  // One agent: pause / resume it, or stop its task while the rest of the squad goes on.
  app.post<{ Params: { id: string; agent: string }; Body: { paused: boolean } }>("/api/squads/:id/agents/:agent/pause", async (req) =>
    ({ ok: true, changed: setAgentPaused(req.params.id, req.params.agent, !!req.body?.paused) }));
  app.post<{ Params: { id: string; agent: string } }>("/api/squads/:id/agents/:agent/stop", async (req) => stopAgent(req.params.id, req.params.agent));
  app.get<{ Params: { id: string } }>("/api/squads/:id/activity", async (req) => ({ busy: busyIn(req.params.id), paused: pausedIn(req.params.id) }));
  app.get<{ Params: { id: string } }>("/api/squads/:id/trace", async (req) => trace(req.params.id));
  app.get<{ Params: { id: string } }>("/api/squads/:id/export", async (req, reply) => {
    reply.header("content-disposition", `attachment; filename="vpie-trace-${req.params.id}.json"`);
    return { squad: db.prepare("SELECT * FROM squads WHERE id = ?").get(req.params.id), events: recentEvents(req.params.id, 100_000),
      usage: db.prepare("SELECT * FROM usage WHERE squad_id = ?").all(req.params.id) };
  });
  app.post<{ Params: { id: string } }>("/api/checkpoints/:id/restore", async (req, reply) => restore(req.params.id) ? { ok: true } : reply.code(404).send({ error: "checkpoint not found" }));
  app.get<{ Params: { id: string } }>("/api/squads/:id/files", async (req) => listWorkspace(req.params.id));
  /** Every artifact of a task as one .zip (node_modules and .git left out, 200 MB cap). */
  app.get<{ Params: { id: string } }>("/api/squads/:id/artifacts.zip", async (req, reply) => {
    const sq = db.prepare("SELECT title FROM squads WHERE id = ?").get(req.params.id) as { title: string } | undefined;
    if (!sq) return reply.code(404).send({ error: "no such task" });
    const root = workspaceDir(req.params.id);
    let total = 0;
    const entries = listWorkspace(req.params.id).filter((f) => (total += f.bytes) <= 200 * 1024 * 1024).map((f) => {
      const full = path.join(root, f.path);
      return { name: f.path, data: fs.readFileSync(full), mtime: fs.statSync(full).mtime };
    });
    const slug = sq.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "task";
    reply.header("content-type", "application/zip").header("content-disposition", `attachment; filename="${slug}-artifacts.zip"`);
    return reply.send(zip(entries));
  });

  app.get<{ Params: { id: string } }>("/api/squads/:id/review", async (req) => {
    const id = req.params.id;
    const summary = db.prepare(`SELECT data FROM events WHERE squad_id = ? AND actor = 'atlas' AND type = 'post' ORDER BY id DESC LIMIT 1`).get(id) as any;
    const tasks = db.prepare("SELECT id, title, agent FROM tasks WHERE squad_id = ? AND parent_id IS NOT NULL").all(id);
    return { files: changedFiles(id), comments: listComments(id), checks: reviewChecks(id), tasks,
      summary: json<any>(summary?.data, {}).text ?? null, review: (db.prepare("SELECT review FROM squads WHERE id = ?").get(id) as any)?.review ?? null };
  });
  app.get<{ Params: { id: string }; Querystring: { path: string } }>("/api/squads/:id/diff", async (req) => fileDiff(req.params.id, req.query.path ?? ""));
  app.post<{ Params: { id: string }; Body: { action: "approve" | "changes"; note?: string } }>("/api/squads/:id/review", async (req) => {
    const id = req.params.id, note = (req.body?.note ?? "").trim();
    if (req.body?.action === "approve") {
      db.prepare("UPDATE squads SET review = 'approved' WHERE id = ?").run(id);
      emit(id, "review.approved", "you", { note });
      emit(id, "post", "you", { text: `Approved the changes.${note ? " " + note : ""}`, mentions: [] });
    } else {
      db.prepare("UPDATE squads SET review = 'changes' WHERE id = ?").run(id);
      const authors = [...new Set(changedFiles(id).flatMap((f) => f.authors))].filter((a) => getAgent(a)?.kind === "llm");
      const text = `${authors.map((a) => "@" + (getAgent(a)?.name ?? a)).join(" ")} changes requested: ${note || "see the open review comments."}`;
      emit(id, "review.changes", "you", { note });
      emit(id, "post", "you", { text, mentions: authors });
      onMentions(id, "you", text, authors, null);
    }
    return { ok: true };
  });
  app.post<{ Body: { squadId: string; path: string; line: number; text: string } }>("/api/comments", async (req, reply) => {
    const b = req.body;
    if (!b?.squadId || !b.path || !b.text?.trim()) return reply.code(400).send({ error: "squadId, path and text are required" });
    return addComment(b.squadId, b.path, b.line, "you", b.text.trim());
  });
  app.post<{ Params: { id: string } }>("/api/comments/:id/resolve", async (req) => ({ ok: resolveComment(req.params.id) }));
  app.post<{ Params: { id: string }; Body: { agent?: string } }>("/api/comments/:id/ask", async (req, reply) => {
    const c = db.prepare("SELECT * FROM review_comments WHERE id = ?").get(req.params.id) as any;
    if (!c) return reply.code(404).send({ error: "not found" });
    const owner = req.body?.agent ?? (db.prepare("SELECT author FROM files WHERE squad_id = ? AND path = ? ORDER BY id DESC LIMIT 1").get(c.squad_id, c.path) as any)?.author;
    if (!owner || getAgent(owner)?.kind !== "llm") return reply.code(400).send({ error: "no agent owns this file" });
    const text = `@${getAgent(owner)!.name} please fix ${c.path}${c.line ? ":" + c.line : ""}: ${c.text}`;
    emit(c.squad_id, "post", "you", { text, mentions: [owner] });
    onMentions(c.squad_id, "you", text, [owner], null);
    return { ok: true, agent: owner };
  });

  /** Workspace files (agent output, uploads, previews). Sandboxed: an agent-written page can't act as you. */
  app.get<{ Params: { id: string; "*": string } }>("/preview/:id/*", async (req, reply) => {
    let f: string;
    try { f = safePath(req.params.id, decodeURIComponent(req.params["*"] || "index.html")); } catch { return reply.code(400).send("bad path"); }
    if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
    if (!fs.existsSync(f)) return reply.code(404).type("text/plain").send("Not found in the squad workspace.");
    reply.header("content-security-policy", "sandbox allow-scripts allow-forms; default-src 'self' 'unsafe-inline' data: blob:; connect-src 'none'");
    reply.header("x-content-type-options", "nosniff");
    return reply.type(MIME[path.extname(f).toLowerCase()] ?? "application/octet-stream").send(fs.readFileSync(f));
  });
  app.post<{ Body: { squadId: string; name: string; data: string; note?: string } }>("/api/uploads", { bodyLimit: 12 * 1024 * 1024 }, async (req, reply) => {
    const { squadId, name, data, note } = req.body ?? ({} as any);
    if (!squadId || !name || !data) return reply.code(400).send({ error: "squadId, name and data are required" });
    const clean = path.basename(name).replace(/[^\w.\-]+/g, "_").slice(0, 80) || "file";
    const rel = `uploads/${Date.now().toString(36)}-${clean}`;
    const f = safePath(squadId, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const buf = Buffer.from(data, "base64");
    if (buf.length > 8 * 1024 * 1024) return reply.code(413).send({ error: "files up to 8 MB" });
    fs.writeFileSync(f, buf);
    const text = (note ?? "").trim();
    const mentions = parseMentions(text);
    emit(squadId, "resource.shared", "you", { path: rel, to: mentions, note: text, bytes: buf.length });
    if (mentions.length) onMentions(squadId, "you", `Shared ${rel}: ${text}`, mentions, null);
    return { path: rel };
  });

  // ---------- agents ----------
  app.get("/api/agents/stats", async () => agentStats());
  app.get("/api/agents/tool-groups", async () => TOOL_GROUPS);
  app.get<{ Params: { id: string } }>("/api/agents/:id/versions", async (req) => agentVersions(req.params.id));
  app.post<{ Params: { id: string }; Body: { version: number } }>("/api/agents/:id/rollback", async (req, reply) => {
    const a = rollbackAgent(req.params.id, Number(req.body?.version));
    if (!a) return reply.code(404).send({ error: "version not found" });
    audit("agent.rollback", "you", { agent: a.id, to: req.body.version, version: a.version });
    return a;
  });
  app.delete<{ Params: { id: string } }>("/api/agents/:id", async (req, reply) => {
    if (!deleteAgent(req.params.id)) return reply.code(400).send({ error: "built-in agents can't be deleted" });
    audit("agent.deleted", "you", { agent: req.params.id });
    return { ok: true };
  });

  // ---------- inbox helpers ----------
  app.get("/api/audit", async () => {
    const rows = db.prepare(`SELECT e.*, s.title squad_title FROM events e LEFT JOIN squads s ON s.id = e.squad_id
      WHERE e.type IN (${AUDIT_TYPES.map(() => "?").join(",")}) AND COALESCE(s.kind,'task') != 'eval' ORDER BY e.id DESC LIMIT 300`).all(...AUDIT_TYPES) as any[];
    return rows.map((r) => ({ id: r.id, ts: r.ts, type: r.type, actor: r.actor, squadId: r.squad_id, squadTitle: r.squad_title, data: json(r.data, {}) }));
  });
  app.get("/api/audit.csv", async (_req, reply) => {
    const rows = db.prepare(`SELECT ts, squad_id, type, actor, data FROM events WHERE type IN (${AUDIT_TYPES.map(() => "?").join(",")}) ORDER BY id`).all(...AUDIT_TYPES) as any[];
    const q = (s: unknown) => `"${String(s ?? "").replace(/"/g, '""')}"`;
    reply.header("content-disposition", 'attachment; filename="vpie-audit.csv"').type("text/csv");
    return ["time,squad,type,actor,data", ...rows.map((r) => [new Date(r.ts).toISOString(), r.squad_id, r.type, r.actor, r.data].map(q).join(","))].join("\n");
  });

  // ---------- memory ----------
  app.get<{ Querystring: { squadId?: string } }>("/api/memory", async (req) => ({ items: listMemory(req.query.squadId), scopes: memoryScopes(req.query.squadId) }));
  app.post<{ Body: { squadId?: string; kind?: string; scope?: string; title?: string; text?: string; url?: string } }>("/api/memory", async (req, reply) => {
    const b = req.body ?? {};
    let text = (b.text ?? "").trim(), title = b.title?.trim();
    if (b.kind === "source" && b.url) {
      if (!/^https?:\/\//.test(b.url)) return reply.code(400).send({ error: "http(s) URL required" });
      try {
        const r = await netFetch(b.url, { redirect: "follow" }, { timeoutMs: 10_000, retries: 1 });
        const raw = await r.text();
        text = raw.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<\/(p|div|h\d|li|tr)>/gi, "\n\n").replace(/<[^>]+>/g, " ")
          .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim().slice(0, 200_000);
        title = title || b.url;
      } catch (e) { return reply.code(400).send({ error: `Couldn't fetch that URL: ${(e as Error).message}` }); }
    }
    if (!text) return reply.code(400).send({ error: "text is required" });
    return addMemory({ squadId: b.scope === "squad" ? b.squadId ?? null : null, kind: b.kind ?? "decision", scope: b.scope ?? "workspace", title, text: text.slice(0, 200_000), author: "you" });
  });
  app.patch<{ Params: { id: string }; Body: { text?: string; status?: string; title?: string } }>("/api/memory/:id", async (req, reply) => {
    const m = updateMemory(Number(req.params.id), req.body ?? {});
    if (!m) return reply.code(404).send({ error: "not found" });
    if (req.body?.status === "active") audit("memory.accepted", "you", { id: m.id, text: m.text.slice(0, 120) });
    return m;
  });
  app.delete<{ Params: { id: string } }>("/api/memory/:id", async (req) => { deleteMemory(Number(req.params.id)); return { ok: true }; });

  // ---------- connections ----------
  app.get("/api/connections/catalog", async () => CATALOG);
  // Connector catalog (MCP Registry, Claude Marketplaces, Docker MCP Catalog, mcpservers.org).
  app.get<{ Querystring: { q?: string; category?: string; sort?: string; kind?: string; source?: string; offset?: string } }>("/api/mcp/catalog", async (req) =>
    searchMcp(req.query.q, req.query.category, req.query.sort, req.query.kind, req.query.source, Number(req.query.offset ?? 0) || 0));
  app.get("/api/mcp/categories", async () => mcpCategories());
  app.get<{ Querystring: { id: string } }>("/api/mcp/server", async (req, reply) => getMcp(req.query.id) ?? reply.code(404).send({ error: "not in the catalog" }));
  app.get<{ Querystring: { service: string } }>("/api/mcp/best", async (req) => bestRemoteFor(req.query.service ?? ""));
  app.get("/api/mcp/sources", async () => { const c = loadMcpCatalog(); return { directories: SOURCES, counts: c.sources, fetchedAt: c.fetchedAt, count: c.count, skipped: c.skipped ?? null }; });
  // Sign in to a connector: OAuth in your browser when the server supports it, otherwise a token page.
  app.post<{ Body: { name: string; url: string; website?: string } }>("/api/connections/oauth/start", async (req, reply) => {
    const { name, url, website } = req.body ?? ({} as any);
    if (!name || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(name) || !url) return reply.code(400).send({ error: "name and url required" });
    try {
      const r = await startAuth(name, url, website);
      if (r.mode === "open") upsertConnection(name, "connected", "you", "No sign-in needed", url);
      return r;
    } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });
  app.get<{ Querystring: { code?: string; state?: string; error?: string; error_description?: string } }>("/oauth/callback", async (req, reply) => {
    reply.type("text/html; charset=utf-8");
    if (req.query.error) return callbackPage(false, req.query.error_description ?? req.query.error);
    try { const name = await finishAuth(req.query.state ?? "", req.query.code ?? ""); return callbackPage(true, `${name} is connected to V-Pie. You can close this window and go back to the app.`); }
    catch (e) { return callbackPage(false, (e as Error).message); }
  });
  app.post<{ Params: { name: string }; Body: { agents: string[] | null } }>("/api/connections/:name/access", async (req) => {
    setAccess(req.params.name, Array.isArray(req.body?.agents) ? req.body.agents : null);
    return listConnections();
  });

  // ---------- governance ----------
  app.get("/api/governance", async () => ({
    policies: policies(), categories: POLICY_CATEGORIES, budgets: budgets(),
    sandbox: { mode: config.sandbox, timeoutSec: 120, network: config.sandbox === "docker" ? "none (container has no network)" : "host network, commands gated by policy",
      limits: config.sandbox === "docker" ? "1 CPU · 1 GB per command" : "your machine's resources", maxParallelAgents: config.maxParallelAgents,
      alwaysBlocked: ["rm -rf / or ~", "git push --force", "mkfs / dd / shutdown", "fork bombs"] },
    keys: listKeys(), mode: credentialSource(), models: listModels().length,
  }));
  app.post<{ Body: Record<string, string> }>("/api/governance/policies", async (req) => {
    const policies = setPolicies(req.body as any);
    return { ...policies, applied: reapplyPolicies() };
  });
  app.post<{ Body: { daily?: number; task?: number } }>("/api/governance/budgets", async (req) => setBudgets(req.body ?? {}));
  // Credit hold: pauses every squad near the daily cap or when Anthropic is out of credit / rate limited.
  app.get("/api/hold", async () => holdInfo());
  app.get("/api/cost-mode", async () => ({ mode: costMode(), modes: COST_MODES, limits: limits() }));
  app.post<{ Body: { mode: CostMode } }>("/api/cost-mode", async (req) => ({ mode: setCostMode(req.body?.mode), modes: COST_MODES, limits: limits() }));
  app.get<{ Querystring: { squadId?: string } }>("/api/recall", async (req) => recallIndex(req.query.squadId));
  app.post("/api/hold/resume", async () => { endHold("you"); return holdInfo(); });
  app.post<{ Body: { pauseAtPct?: number } }>("/api/hold/settings", async (req) => { if (req.body?.pauseAtPct) setPauseAtPct(req.body.pauseAtPct); return holdInfo(); });

  // ---------- remote machines (SSH) ----------
  app.get("/api/machines", async () => listMachines());
  app.post<{ Body: MachineInput }>("/api/machines", async (req, reply) => {
    try { return saveMachine(req.body ?? ({} as MachineInput)); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });
  app.patch<{ Params: { id: string }; Body: { mode?: MachineMode; everywhere?: boolean; label?: string } }>("/api/machines/:id", async (req, reply) => {
    try { return updateMachine(req.params.id, req.body ?? {}) ?? reply.code(404).send({ error: "no such machine" }); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });
  app.delete<{ Params: { id: string } }>("/api/machines/:id", async (req) => { deleteMachine(req.params.id); return { ok: true }; });
  app.post<{ Params: { id: string } }>("/api/machines/:id/probe", async (req, reply) => {
    try { return await probeMachine(req.params.id); } catch (e) { return reply.code(404).send({ error: (e as Error).message }); }
  });
  app.post<{ Params: { id: string }; Body: { fingerprint: string } }>("/api/machines/:id/trust", async (req, reply) => {
    try { trustMachine(req.params.id, String(req.body?.fingerprint ?? "")); return await probeMachine(req.params.id); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });

  // ---------- automations ----------
  app.get("/api/automations", async () => listAutomations());
  app.post<{ Body: { text: string } }>("/api/automations/draft", async (req, reply) => {
    const t = (req.body?.text ?? "").trim();
    if (t.length < 8) return reply.code(400).send({ error: "Describe what should happen and when." });
    return draftFromText(t);
  });
  app.post<{ Body: any }>("/api/automations", async (req, reply) => {
    try { return saveAutomation(req.body as any); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  });
  app.patch<{ Params: { id: string }; Body: { enabled: boolean } }>("/api/automations/:id", async (req) => setEnabled(req.params.id, !!req.body?.enabled));
  app.delete<{ Params: { id: string } }>("/api/automations/:id", async (req) => { deleteAutomation(req.params.id); return { ok: true }; });
  app.post<{ Params: { id: string } }>("/api/automations/:id/run", async (req, reply) => {
    const sid = fire(req.params.id, "run now");
    return sid ? { squadId: sid } : reply.code(404).send({ error: "not found" });
  });
  /** Inbound webhook: POST /api/hooks/<id> with header x-vpie-token. The body is passed to the squad as data. */
  app.post<{ Params: { id: string }; Querystring: { token?: string } }>("/api/hooks/:id", async (req, reply) => {
    const a = getAutomation(req.params.id);
    const token = (req.headers["x-vpie-token"] as string) ?? req.query.token;
    if (!a || a.trigger.type !== "webhook" || !a.enabled || token !== a.trigger.token) return reply.code(404).send({ error: "not found" });
    return { squadId: fire(a.id, "webhook", typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? {})) };
  });

  // ---------- skills ----------
  app.get<{ Querystring: { q?: string; category?: string; sort?: string; offset?: string } }>("/api/skills/catalog", async (req) =>
    searchCatalog(req.query.q ?? "", req.query.category ?? "", req.query.sort ?? "installs", Number(req.query.offset ?? 0)));
  app.get("/api/skills/categories", async () => categories());
  app.get("/api/skills", async () => {
    const agents = listAgents();
    return listInstalled().map((s) => ({ ...s, agents: agents.filter((a) => a.skills?.includes(s.id)).map((a) => a.id) }));
  });
  app.get<{ Querystring: { id: string } }>("/api/skills/preview", async (req, reply) => {
    try { const p = await previewSkill(req.query.id); return { id: req.query.id, md: p.md, name: p.fm.name ?? p.entry.n, description: p.fm.description ?? p.entry.d, repo: p.entry.r, path: p.entry.p }; }
    catch (e) { return reply.code(502).send({ error: `Couldn't fetch the skill from GitHub: ${(e as Error).message}` }); }
  });
  app.post<{ Body: { id: string; agents?: string[] } }>("/api/skills/install", async (req, reply) => {
    try {
      const s = await installSkill(req.body?.id ?? "");
      for (const aid of req.body?.agents ?? []) { const a = getAgent(aid); if (a?.kind === "llm" && !a.skills?.includes(s.id)) saveAgent({ ...a, skills: [...(a.skills ?? []), s.id] }); }
      recheckSuggestions();
      return s;
    } catch (e) { return reply.code(502).send({ error: `Install failed: ${(e as Error).message}` }); }
  });
  app.post<{ Body: { id: string; agents: string[] } }>("/api/skills/attach", async (req, reply) => {
    const id = req.body?.id;
    if (!id || !getInstalled(id)) return reply.code(404).send({ error: "install the skill first" });
    const want = new Set(req.body.agents ?? []);
    for (const a of listAgents().filter((x) => x.kind === "llm")) {
      const has = a.skills?.includes(id) ?? false;
      if (has !== want.has(a.id)) saveAgent({ ...a, skills: want.has(a.id) ? [...(a.skills ?? []), id] : (a.skills ?? []).filter((s) => s !== id) });
    }
    recheckSuggestions();
    return { ok: true };
  });
  app.delete<{ Querystring: { id: string } }>("/api/skills", async (req) => {
    for (const a of listAgents()) if (a.skills?.includes(req.query.id)) saveAgent({ ...a, skills: a.skills.filter((s) => s !== req.query.id) });
    uninstallSkill(req.query.id);
    return { ok: true };
  });
  app.post("/api/skills/catalog/refresh", async (_req, reply) => {
    try { return await refreshCatalog(); } catch (e) { return reply.code(502).send({ error: `Couldn't refresh the catalog: ${(e as Error).message}` }); }
  });

  // ---------- evals ----------
  app.get("/api/evals", async () => evalSummary());
  app.post<{ Body: { agent?: string } }>("/api/evals/run", async (req, reply) => {
    const b = runEvals(req.body?.agent);
    return b ? { batch: b } : reply.code(409).send({ error: "An eval run is already in progress." });
  });
  app.post<{ Body: any }>("/api/evals/cases", async (req, reply) => {
    const b: any = req.body ?? {};
    if (!b.agent || !b.title || !b.brief) return reply.code(400).send({ error: "agent, title and brief are required" });
    return saveCase({ agent: b.agent, title: b.title, brief: b.brief, checks: Array.isArray(b.checks) && b.checks.length ? b.checks : [{ type: "task_done" }] });
  });
  app.delete<{ Params: { id: string } }>("/api/evals/cases/:id", async (req) => { deleteCase(req.params.id); return { ok: true }; });
}

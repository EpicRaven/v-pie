import { getPersona } from "./appearance.js";
import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { getAgent, listAgents, saveAgent, seedAgents } from "./agents.js";
import { startScheduler } from "./automations.js";
import { seedCases } from "./evals.js";
import { startScout } from "./scout.js";
import { startRecall } from "./recall.js";
import { registerRoutes } from "./routes.js";
import { audit } from "./settings.js";
import { bus, emit, parseMentions, recentEvents } from "./bus.js";
import { config, VERSION } from "./config.js";
import { listConnections, removeConnection, upsertConnection } from "./connections.js";
import { forgetGrant } from "./oauth.js";
import { db } from "./db.js";
import { approveAll, listInbox, resolveItem, type Resolution } from "./inbox.js";
import { autoApproves, setAutoApprove } from "./tools.js";
import { reapplyPolicies } from "./reapply.js";
import { wallet } from "./ledger.js";
import { dropTask, onMentions, queueStats } from "./orchestrator.js";
import { addKey, addModelManually, credentialSource, deleteKey, fetchModels, getProvider, hasAnthropic, listKeys, listModels, setProviderPrices, type AddProvider } from "./providers.js";
import { PRESETS, presetOf } from "./provider-catalog.js";
import { listTasks } from "./tasks.js";
import type { AgentDef, VEvent } from "./types.js";

seedAgents();
seedCases();
startScout();
startRecall();
export const app = Fastify({ logger: false });
// Same-origin in production; the Next dev server (port 3000) in development. Pages served from
// /preview run sandboxed with an opaque origin, so they can't call this API as you.
const devOrigins = new Set((process.env.VPIE_ALLOWED_ORIGINS ?? "http://localhost:3000,http://127.0.0.1:3000").split(","));
await app.register(cors, { origin: (origin, cb) => cb(null, !origin || devOrigins.has(origin)) });
await app.register(websocket);

const squads = (all = false) => db.prepare(`SELECT s.id, s.title, s.status, s.created_at, s.kind, s.origin, s.paused, s.review,
  (SELECT COALESCE(SUM(cost),0) FROM usage u WHERE u.squad_id = s.id) cost,
  (SELECT COUNT(*) FROM inbox i WHERE i.squad_id = s.id AND i.status = 'pending') pending
  FROM squads s ${all ? "" : "WHERE COALESCE(s.kind,'task') != 'eval'"} ORDER BY s.created_at DESC LIMIT 100`).all();

app.get("/api/health", async () => ({ ok: true, version: VERSION, mode: credentialSource(), queue: queueStats() }));
app.get<{ Querystring: { all?: string } }>("/api/squads", async (req) => squads(req.query.all === "1"));
app.get<{ Params: { id: string } }>("/api/squads/:id", async (req) => ({
  squad: db.prepare("SELECT * FROM squads WHERE id = ?").get(req.params.id),
  tasks: listTasks(req.params.id),
  events: recentEvents(req.params.id, 3000),
  memory: db.prepare("SELECT text, author, ts FROM memory WHERE squad_id = ? ORDER BY id").all(req.params.id),
  cost: (db.prepare("SELECT COALESCE(SUM(cost),0) c FROM usage WHERE squad_id = ?").get(req.params.id) as any).c,
}));

app.post<{ Body: { text: string; title?: string } }>("/api/tasks", async (req, reply) => {
  const text = (req.body?.text ?? "").trim();
  if (!text) return reply.code(400).send({ error: "text is required" });
  return { squadId: dropTask(text, req.body.title) };
});

app.post<{ Body: { squadId: string; text: string } }>("/api/posts", async (req, reply) => {
  const { squadId, text } = req.body ?? ({} as any);
  if (!squadId || !text?.trim()) return reply.code(400).send({ error: "squadId and text are required" });
  const mentions = parseMentions(text);
  // A message with no @tag goes to Atlas, so you always get an answer, even after the squad finished or was stopped.
  // @all (or @everyone, @squad) reaches every agent working in this squad, Atlas included.
  const ALL = ["all", "everyone", "squad"];
  const members = () => {
    const ids = (db.prepare("SELECT DISTINCT agent FROM tasks WHERE squad_id = ? AND agent IS NOT NULL").all(squadId) as { agent: string }[]).map((r) => r.agent);
    const llm = [...new Set(["atlas", ...ids])].filter((id) => getAgent(id)?.kind === "llm");
    return llm.length > 1 ? llm : listAgents().filter((a) => a.kind === "llm" && a.builtin).map((a) => a.id);
  };
  const named = mentions.some((m) => ALL.includes(m)) ? [...new Set([...mentions.filter((m) => !ALL.includes(m)), ...members()])] : mentions;
  const to = named.some((m) => m !== "you") ? named : ["atlas"];
  // Messaging a stopped squad wakes it again.
  if ((db.prepare("SELECT status FROM squads WHERE id = ?").get(squadId) as any)?.status === "stopped") {
    db.prepare("UPDATE squads SET status = 'running' WHERE id = ?").run(squadId); emit(squadId, "squad.restarted", "you", { by: "mention" });
  }
  const ev = emit(squadId, "post", "you", { text, mentions });
  // Tagged agents with a persona that uses emojis acknowledge right away (no model call).
  for (const m of to) { const p = getPersona(m); if (p && p.emoji !== "off" && ev?.id) emit(squadId, "reaction", m, { to: ev.id, emoji: p.signature || "👀" }); }
  onMentions(squadId, "you", text, to, null);
  return { ok: true };
});

app.get<{ Querystring: { status?: string } }>("/api/inbox", async (req) => listInbox(req.query.status));
app.post<{ Params: { id: string }; Body: Resolution }>("/api/inbox/:id/resolve", async (req, reply) => {
  const item = resolveItem(req.params.id, req.body);
  return item ?? reply.code(404).send({ error: "not found or already resolved" });
});

app.post<{ Body: { squadId?: string; keepApproving?: boolean } }>("/api/inbox/approve-all", async (req) => {
  const b = req.body ?? {};
  const done = approveAll(b.squadId);
  const squads = b.squadId ? [b.squadId] : [...new Set(done.map((i) => i.squadId))];
  if (b.keepApproving) for (const s of squads) setAutoApprove(s, true);
  audit("inbox.approve_all", "you", { squadId: b.squadId ?? null, count: done.length, keepApproving: !!b.keepApproving });
  return { approved: done.length, keepApproving: !!b.keepApproving };
});
app.get<{ Params: { id: string } }>("/api/squads/:id/auto-approve", async (req) => ({ on: autoApproves(req.params.id) }));
app.post<{ Params: { id: string }; Body: { on: boolean } }>("/api/squads/:id/auto-approve", async (req) => { setAutoApprove(req.params.id, !!req.body?.on); return { on: autoApproves(req.params.id) }; });

app.get("/api/agents", async () => listAgents());
app.post<{ Body: Partial<AgentDef> & { name: string; role: string; prompt: string } }>("/api/agents", async (req, reply) => {
  const b = req.body;
  if (!b?.name || !b.role || !b.prompt) return reply.code(400).send({ error: "name, role and prompt are required" });
  const id = (b.id ?? b.name).toLowerCase().replace(/[^a-z0-9-]/g, "");
  if (!id || ["you", "evals", "automation"].includes(id)) return reply.code(400).send({ error: "pick another handle" });
  const existing = getAgent(id);
  if (existing?.kind === "system") return reply.code(400).send({ error: "system agents can't be replaced" });
  const a = saveAgent({ ...existing, id, name: b.name, role: b.role, prompt: b.prompt, kind: "llm",
    model: b.model ?? existing?.model ?? "claude-sonnet-5-5", effort: b.effort ?? existing?.effort ?? "medium",
    budgetTaskUsd: b.budgetTaskUsd ?? existing?.budgetTaskUsd ?? 1, builtin: existing?.builtin ?? false,
    tasks: b.tasks ?? existing?.tasks ?? [], tools: b.tools ?? existing?.tools ?? [], autonomy: b.autonomy ?? existing?.autonomy ?? "default",
    dailyBudgetUsd: b.dailyBudgetUsd ?? existing?.dailyBudgetUsd, skills: b.skills ?? existing?.skills ?? [], bio: b.bio ?? existing?.bio ?? b.prompt.split(/(?<=\.)\s/)[0].slice(0, 140) });
  audit("agent.saved", "you", { agent: a.id, version: a.version });
  return a;
});
app.patch<{ Params: { id: string }; Body: Partial<AgentDef> }>("/api/agents/:id", async (req, reply) => {
  const a = getAgent(req.params.id);
  if (!a) return reply.code(404).send({ error: "not found" });
  const b = req.body ?? {};
  const allowed = ["model", "effort", "prompt", "role", "name", "bio", "budgetTaskUsd", "dailyBudgetUsd", "tasks", "tools", "autonomy", "skills"] as const;
  const patch = Object.fromEntries(allowed.filter((k) => b[k] !== undefined && b[k] !== "").map((k) => [k, b[k]]));
  if (a.kind === "system") for (const k of ["model", "effort", "prompt", "tools"]) delete (patch as any)[k];
  const next = saveAgent({ ...a, ...patch });
  audit("agent.saved", "you", { agent: next.id, version: next.version, fields: Object.keys(patch) });
  if ("autonomy" in patch) reapplyPolicies(next.id); // a looser or stricter agent applies to what it's waiting on now
  return next;
});

// Settings → Models & keys
app.get("/api/settings/keys", async () => ({ keys: listKeys(), mode: credentialSource(), anthropic: hasAnthropic() }));
app.get("/api/providers/presets", async () => PRESETS);
app.post<{ Body: AddProvider }>("/api/settings/keys", async (req, reply) => {
  const b = req.body ?? {};
  const preset = presetOf(b.preset ?? b.provider ?? "anthropic");
  if (!preset) return reply.code(400).send({ error: "Unknown provider." });
  const key = (b.key ?? "").trim();
  if (preset.kind === "anthropic" && key.length < 20) return reply.code(400).send({ error: "That doesn't look like an API key." });
  let k; try { k = addKey({ ...b, key, preset: preset.id }); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
  try {
    const models = await fetchModels(k.id);
    audit("key.added", "you", { provider: preset.id, last4: k.last4 });
    return { key: getProvider(k.id), models, found: models.filter((m) => m.provider === (k.kind === "anthropic" ? "anthropic" : k.id)).length };
  } catch (e) {
    const msg = (e as Error).message;
    // Wrong key or no such endpoint: don't keep it. Anything else (no /models list): keep it and let you add model ids.
    if (preset.kind === "anthropic" || /\b(401|403|404)\b|unauthor|invalid.*key|ECONNREFUSED|fetch failed|ENOTFOUND|Couldn't reach/i.test(msg)) {
      deleteKey(k.id);
      return reply.code(400).send({ error: /Couldn't reach/.test(msg) ? msg.replace(/^.*?(Couldn't reach)/, "$1") : /ECONNREFUSED|fetch failed/i.test(msg) ? `Couldn't reach ${k.baseUrl ?? preset.name}. Is it running?` : `The provider rejected it: ${msg}` });
    }
    audit("key.added", "you", { provider: preset.id, last4: k.last4 });
    return { key: getProvider(k.id), models: listModels(), found: 0, warning: `Saved, but its model list didn't load (${msg}). Add model ids by hand.` };
  }
});
app.patch<{ Params: { id: string }; Body: { priceIn?: number | null; priceOut?: number | null } }>("/api/settings/keys/:id", async (req, reply) =>
  setProviderPrices(req.params.id, req.body?.priceIn ?? null, req.body?.priceOut ?? null) ?? reply.code(404).send({ error: "not found" }));
app.delete<{ Params: { id: string } }>("/api/settings/keys/:id", async (req) => { deleteKey(req.params.id); audit("key.removed", "you", { id: req.params.id }); return { ok: true }; });
app.get("/api/models", async () => listModels());
app.post<{ Body: { provider?: string } }>("/api/models/refresh", async (req, reply) => {
  if (credentialSource() === "mock") return reply.code(400).send({ error: "Add a provider first." });
  try { return await fetchModels(req.body?.provider); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
});
app.post<{ Body: { provider: string; model: string } }>("/api/models/manual", async (req, reply) => {
  try { return addModelManually(String(req.body?.provider ?? ""), String(req.body?.model ?? "").trim()); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
});
/** One switch for people who don't use Claude: every model-driven agent moves to this model (each change is a new agent version). */
app.post<{ Body: { model: string } }>("/api/agents/use-model", async (req, reply) => {
  const model = String(req.body?.model ?? "");
  if (!listModels().some((m) => m.id === model) && !model.startsWith("claude-")) return reply.code(400).send({ error: "Pick a model from the list." });
  const changed = listAgents().filter((a) => a.kind === "llm" && a.model !== model);
  for (const a of changed) saveAgent({ ...a, model });
  return { changed: changed.length };
});

app.get("/api/connections", async () => listConnections());
app.post<{ Body: { name: string; url: string; token?: string } }>("/api/connections", async (req, reply) => {
  const { name, url, token } = req.body ?? ({} as any);
  if (!name || !/^https:\/\//.test(url ?? "")) return reply.code(400).send({ error: "name and an https url are required" });
  upsertConnection(name, "connected", "you", "added manually", url, token);
  return listConnections();
});
app.delete<{ Params: { name: string } }>("/api/connections/:name", async (req) => { removeConnection(req.params.name); forgetGrant(req.params.name); return { ok: true }; });

app.get("/api/wallet", async () => wallet());
registerRoutes(app);

app.register(async (f) => {
  f.get("/ws", { websocket: true }, (socket) => {
    const send = (ev: VEvent) => socket.send(JSON.stringify(ev));
    bus.on("event", send);
    socket.on("close", () => bus.off("event", send));
  });
});

// Serve the built web UI (web/out) from the same port. WEB_DIR overrides it (the .deb sets this).
const webDir = process.env.WEB_DIR ? path.resolve(process.env.WEB_DIR) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/out");
if (fs.existsSync(webDir)) {
  // wildcard: files are looked up on disk per request, so an engine that keeps running across an
  // update still serves the new build's assets. Hashed assets cache forever; HTML never does.
  await app.register(fastifyStatic, { root: webDir, prefix: "/", wildcard: true, index: ["index.html"], cacheControl: false,
    setHeaders: (res, file) => res.setHeader("cache-control", file.includes(`${path.sep}_next${path.sep}static${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache") });
  app.setNotFoundHandler((req, reply) => {
    const p = req.url.split("?")[0];
    // A missing script or stylesheet must be a 404, never the HTML page (that renders an unstyled, dead app).
    if (p.startsWith("/api") || p.startsWith("/_next/") || /\.[a-z0-9]+$/i.test(p) && !p.endsWith(".html")) return reply.code(404).header("cache-control", "no-store").send({ error: "not found" });
    return reply.header("cache-control", "no-cache").sendFile("index.html");
  });
}

if (process.env.VPIE_NO_LISTEN !== "1") {
  startScheduler();
  await app.listen({ port: config.port, host: process.env.HOST || "127.0.0.1" });
  console.log(`V-Pie server on http://localhost:${config.port}  ·  mode: ${credentialSource()}`);
}

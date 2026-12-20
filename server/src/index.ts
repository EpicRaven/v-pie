import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { getAgent, listAgents, saveAgent, seedAgents } from "./agents.js";
import { bus, emit, parseMentions, recentEvents } from "./bus.js";
import { config } from "./config.js";
import { listConnections, removeConnection, upsertConnection } from "./connections.js";
import { db } from "./db.js";
import { listInbox, resolveItem, type Resolution } from "./inbox.js";
import { wallet } from "./ledger.js";
import { dropTask, onMentions, queueStats } from "./orchestrator.js";
import { addKey, credentialSource, deleteKey, fetchModels, listKeys, listModels } from "./providers.js";
import { listTasks } from "./tasks.js";
import type { AgentDef, VEvent } from "./types.js";

seedAgents();
export const app = Fastify({ logger: false });
await app.register(cors, { origin: true });
await app.register(websocket);

const squads = () => db.prepare("SELECT id, title, status, created_at FROM squads ORDER BY created_at DESC LIMIT 50").all();

app.get("/api/health", async () => ({ ok: true, mode: credentialSource(), queue: queueStats() }));
app.get("/api/squads", async () => squads());
app.get<{ Params: { id: string } }>("/api/squads/:id", async (req) => ({
  squad: db.prepare("SELECT * FROM squads WHERE id = ?").get(req.params.id),
  tasks: listTasks(req.params.id),
  events: recentEvents(req.params.id),
  memory: db.prepare("SELECT text, author, ts FROM memory WHERE squad_id = ? ORDER BY id").all(req.params.id),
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
  emit(squadId, "post", "you", { text, mentions });
  onMentions(squadId, "you", text, mentions, null);
  return { ok: true };
});

app.get<{ Querystring: { status?: string } }>("/api/inbox", async (req) => listInbox(req.query.status));
app.post<{ Params: { id: string }; Body: Resolution }>("/api/inbox/:id/resolve", async (req, reply) => {
  const item = resolveItem(req.params.id, req.body);
  return item ?? reply.code(404).send({ error: "not found or already resolved" });
});

app.get("/api/agents", async () => listAgents());
app.post<{ Body: Partial<AgentDef> & { name: string; role: string; prompt: string } }>("/api/agents", async (req, reply) => {
  const b = req.body;
  if (!b?.name || !b.role || !b.prompt) return reply.code(400).send({ error: "name, role and prompt are required" });
  const id = (b.id ?? b.name).toLowerCase().replace(/[^a-z0-9-]/g, "");
  const existing = getAgent(id);
  const a: AgentDef = { id, name: b.name, role: b.role, prompt: b.prompt, kind: "llm",
    model: b.model ?? existing?.model ?? "claude-sonnet-5-5", effort: b.effort ?? existing?.effort ?? "medium",
    budgetTaskUsd: b.budgetTaskUsd ?? existing?.budgetTaskUsd ?? 1, builtin: existing?.builtin ?? false };
  saveAgent(a);
  return a;
});
app.patch<{ Params: { id: string }; Body: Partial<AgentDef> }>("/api/agents/:id", async (req, reply) => {
  const a = getAgent(req.params.id);
  if (!a) return reply.code(404).send({ error: "not found" });
  const { model, effort, prompt, budgetTaskUsd, role } = req.body ?? {};
  const next = { ...a, ...(model && { model }), ...(effort && { effort }), ...(prompt && { prompt }), ...(role && { role }),
    ...(budgetTaskUsd !== undefined && { budgetTaskUsd }) };
  saveAgent(next);
  return next;
});

// Settings → Models & keys
app.get("/api/settings/keys", async () => ({ keys: listKeys(), mode: credentialSource() }));
app.post<{ Body: { provider?: "anthropic"; label?: string; key: string } }>("/api/settings/keys", async (req, reply) => {
  const key = (req.body?.key ?? "").trim();
  if (key.length < 20) return reply.code(400).send({ error: "That doesn't look like an API key." });
  const k = addKey(req.body.provider ?? "anthropic", req.body.label ?? "", key);
  try { const models = await fetchModels(); return { key: k, models }; }
  catch (e) { deleteKey(k.id); return reply.code(400).send({ error: `Key saved but rejected by the provider: ${(e as Error).message}` }); }
});
app.delete<{ Params: { id: string } }>("/api/settings/keys/:id", async (req) => { deleteKey(req.params.id); return { ok: true }; });
app.get("/api/models", async () => listModels());
app.post("/api/models/refresh", async (_req, reply) => {
  if (credentialSource() === "mock") return reply.code(400).send({ error: "Add an API key first." });
  try { return await fetchModels(); } catch (e) { return reply.code(400).send({ error: (e as Error).message }); }
});

app.get("/api/connections", async () => listConnections());
app.post<{ Body: { name: string; url: string; token?: string } }>("/api/connections", async (req, reply) => {
  const { name, url, token } = req.body ?? ({} as any);
  if (!name || !/^https:\/\//.test(url ?? "")) return reply.code(400).send({ error: "name and an https url are required" });
  upsertConnection(name, "connected", "you", "added manually", url, token);
  return listConnections();
});
app.delete<{ Params: { name: string } }>("/api/connections/:name", async (req) => { removeConnection(req.params.name); return { ok: true }; });

app.get("/api/wallet", async () => wallet());

app.register(async (f) => {
  f.get("/ws", { websocket: true }, (socket) => {
    const send = (ev: VEvent) => socket.send(JSON.stringify(ev));
    bus.on("event", send);
    socket.on("close", () => bus.off("event", send));
  });
});

// Serve the built web UI (web/out) from the same port. WEB_DIR overrides it (the .deb sets this).
const webDir = process.env.WEB_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/out");
if (fs.existsSync(webDir)) {
  await app.register(fastifyStatic, { root: webDir, prefix: "/", wildcard: false });
  app.setNotFoundHandler((req, reply) => req.url.startsWith("/api") ? reply.code(404).send({ error: "not found" }) : reply.sendFile("index.html"));
}

if (process.env.VPIE_NO_LISTEN !== "1") {
  await app.listen({ port: config.port, host: "0.0.0.0" });
  console.log(`V-Pie server on http://localhost:${config.port}  ·  mode: ${credentialSource()}`);
}

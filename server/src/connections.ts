import { db, json } from "./db.js";
import { decrypt, encrypt } from "./secrets.js";
import { audit, policies } from "./settings.js";

export interface Connection { name: string; url: string | null; status: "pending" | "connected" | "denied"; requestedBy: string; reason: string; ts: number;
  hasToken: boolean; access: string[] | null; calls: number; lastUsed: number | null }

export function listConnections(): Connection[] {
  const usage = new Map((db.prepare(`SELECT json_extract(data, '$.server') s, COUNT(*) n, MAX(ts) last FROM events WHERE type = 'mcp.call' GROUP BY s`).all() as any[])
    .map((r) => [r.s, r])); 
  return (db.prepare("SELECT name, url, status, requested_by, reason, ts, token_enc, access FROM connections ORDER BY ts DESC").all() as any[])
    .map((r) => ({ name: r.name, url: r.url, status: r.status, requestedBy: r.requested_by, reason: r.reason, ts: r.ts,
      hasToken: !!r.token_enc, access: json<string[] | null>(r.access, null), calls: usage.get(r.name)?.n ?? 0, lastUsed: usage.get(r.name)?.last ?? null }));
}
export function getConnection(name: string) {
  return listConnections().find((c) => c.name === name.toLowerCase());
}
export function upsertConnection(name: string, status: Connection["status"], requestedBy: string, reason: string, url?: string, token?: string) {
  const prev = getConnection(name);
  db.prepare(`INSERT INTO connections (name, url, token_enc, status, requested_by, reason, ts) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(name) DO UPDATE SET url = COALESCE(excluded.url, url), token_enc = COALESCE(excluded.token_enc, token_enc),
    status = excluded.status, requested_by = excluded.requested_by, reason = excluded.reason, ts = excluded.ts`)
    .run(name.toLowerCase(), url ?? null, token ? encrypt(token) : null, status, requestedBy, reason, Date.now());
  if (prev?.status !== status && status !== "pending") audit(`connection.${status}`, requestedBy === "you" ? "you" : "plug", { name, for: requestedBy });
}
export function removeConnection(name: string) {
  db.prepare("DELETE FROM connections WHERE name = ?").run(name.toLowerCase());
  audit("connection.removed", "you", { name });
}
/** null = every agent may use it. */
export function setAccess(name: string, agents: string[] | null) {
  db.prepare("UPDATE connections SET access = ? WHERE name = ?").run(agents ? JSON.stringify(agents) : null, name.toLowerCase());
  audit("connection.access", "you", { name, agents });
}

/** Connected remote MCP servers this agent may use, in the shape the Messages API MCP connector
 *  expects. The token goes to the API for the connection, never into a prompt. */
export function mcpServersForRequest(agentId?: string) {
  if (policies().mcp === "block") return [];
  const rows = db.prepare("SELECT name, url, token_enc, access FROM connections WHERE status = 'connected' AND url IS NOT NULL ORDER BY name").all() as any[];
  return rows.filter((r) => { const a = json<string[] | null>(r.access, null); return !agentId || !a || a.includes(agentId); }).map((r) => ({
    type: "url" as const, name: r.name as string, url: r.url as string,
    ...(r.token_enc ? { authorization_token: decrypt(r.token_enc) } : {}),
  }));
}

import { db } from "./db.js";
import { decrypt, encrypt } from "./secrets.js";

export interface Connection { name: string; url: string | null; status: "pending" | "connected" | "denied"; requestedBy: string; reason: string; ts: number }

export function listConnections(): Connection[] {
  return (db.prepare("SELECT name, url, status, requested_by, reason, ts FROM connections ORDER BY ts DESC").all() as any[])
    .map((r) => ({ name: r.name, url: r.url, status: r.status, requestedBy: r.requested_by, reason: r.reason, ts: r.ts }));
}
export function getConnection(name: string) {
  return listConnections().find((c) => c.name === name.toLowerCase());
}
export function upsertConnection(name: string, status: Connection["status"], requestedBy: string, reason: string, url?: string, token?: string) {
  db.prepare(`INSERT INTO connections (name, url, token_enc, status, requested_by, reason, ts) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(name) DO UPDATE SET url = COALESCE(excluded.url, url), token_enc = COALESCE(excluded.token_enc, token_enc),
    status = excluded.status, requested_by = excluded.requested_by, reason = excluded.reason, ts = excluded.ts`)
    .run(name.toLowerCase(), url ?? null, token ? encrypt(token) : null, status, requestedBy, reason, Date.now());
}
export function removeConnection(name: string) { db.prepare("DELETE FROM connections WHERE name = ?").run(name.toLowerCase()); }

/** Connected remote MCP servers, in the shape the Messages API MCP connector expects.
 *  The token is sent to the API for the connection, never placed in a prompt. */
export function mcpServersForRequest() {
  const rows = db.prepare("SELECT name, url, token_enc FROM connections WHERE status = 'connected' AND url IS NOT NULL ORDER BY name").all() as any[];
  return rows.map((r) => ({
    type: "url" as const, name: r.name as string, url: r.url as string,
    ...(r.token_enc ? { authorization_token: decrypt(r.token_enc) } : {}),
  }));
}

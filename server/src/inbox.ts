import { emit } from "./bus.js";
import { db, json, uid } from "./db.js";
import type { InboxItem, InboxKind } from "./types.js";

export interface Resolution { decision: "approved" | "denied" | "answered" | "dismissed"; response?: string; data?: Record<string, string> }

/** Agents that need a human await one of these promises. Only that agent's lane pauses;
 *  everyone else keeps working. (MVP: waits are in memory, so a server restart drops them.) */
const waiting = new Map<string, (r: Resolution) => void>();

const row = (r: any): InboxItem => ({ id: r.id, squadId: r.squad_id, kind: r.kind, agent: r.agent, title: r.title,
  detail: json(r.detail, {}), risk: r.risk, status: r.status, response: r.response, ts: r.ts });

export function createItem(squadId: string, kind: InboxKind, agent: string, title: string,
  detail: Record<string, unknown>, risk: InboxItem["risk"] = "low"): { item: InboxItem; wait: Promise<Resolution> } {
  const item: InboxItem = { id: uid("inb"), squadId, kind, agent, title, detail, risk, status: "pending", response: null, ts: Date.now() };
  db.prepare("INSERT INTO inbox (id, squad_id, kind, agent, title, detail, risk, status, response, ts) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(item.id, squadId, kind, agent, title, JSON.stringify(detail), risk, "pending", null, item.ts);
  emit(squadId, "inbox.created", agent, { item });
  const wait = new Promise<Resolution>((resolve) => waiting.set(item.id, resolve));
  return { item, wait };
}

export function resolveItem(id: string, r: Resolution): InboxItem | null {
  const cur = db.prepare("SELECT * FROM inbox WHERE id = ?").get(id) as any;
  if (!cur || cur.status !== "pending") return null;
  db.prepare("UPDATE inbox SET status = ?, response = ? WHERE id = ?").run(r.decision, r.response ?? null, id);
  const item = row({ ...cur, status: r.decision, response: r.response ?? null });
  emit(item.squadId, "inbox.resolved", "you", { id, decision: r.decision, response: r.response ?? null, kind: item.kind });
  waiting.get(id)?.(r);
  waiting.delete(id);
  return item;
}

export function listInbox(status?: string): InboxItem[] {
  const rows = status
    ? db.prepare("SELECT * FROM inbox WHERE status = ? ORDER BY ts DESC LIMIT 200").all(status)
    : db.prepare("SELECT * FROM inbox ORDER BY ts DESC LIMIT 200").all();
  return (rows as any[]).map(row);
}

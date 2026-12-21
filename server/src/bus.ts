import { EventEmitter } from "node:events";
import { db, json } from "./db.js";
import type { VEvent } from "./types.js";

/** Every post, tag, tool call, handoff and progress tick is one event. The feed, the
 *  live flow, the inbox badges and the audit log are all views of this one stream. */
export const bus = new EventEmitter();
bus.setMaxListeners(100);

const insert = db.prepare("INSERT INTO events (ts, squad_id, type, actor, data) VALUES (?, ?, ?, ?, ?)");

/** Squads deleted while an agent was mid-step: their late events are dropped instead of resurrecting the feed. */
export const deletedSquads = new Set<string>();

export function emit(squadId: string, type: string, actor: string, data: Record<string, unknown> = {}): VEvent {
  const ts = Date.now();
  if (deletedSquads.has(squadId)) return { id: 0, ts, squadId, type, actor, data };
  const r = insert.run(ts, squadId, type, actor, JSON.stringify(data));
  const ev: VEvent = { id: Number(r.lastInsertRowid), ts, squadId, type, actor, data };
  bus.emit("event", ev);
  return ev;
}

export function recentEvents(squadId: string, limit = 400): VEvent[] {
  const rows = db.prepare("SELECT * FROM events WHERE squad_id = ? ORDER BY id DESC LIMIT ?").all(squadId, limit) as any[];
  return rows.reverse().map((r) => ({ id: r.id, ts: r.ts, squadId: r.squad_id, type: r.type, actor: r.actor, data: json(r.data, {}) }));
}

/** Pull @mentions out of free text. "@You" is the human. */
export function parseMentions(text: string): string[] {
  return [...new Set([...text.matchAll(/@([a-zA-Z][\w-]*)/g)].map((m) => m[1].toLowerCase()))];
}

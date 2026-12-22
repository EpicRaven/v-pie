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
  // Eval runs have no human: record that one was needed, then answer for them.
  const squadKind = (db.prepare("SELECT kind FROM squads WHERE id = ?").get(squadId) as any)?.kind;
  if (squadKind === "eval") setTimeout(() => resolveItem(item.id, item.kind === "question"
    ? { decision: "answered", response: "No human is available in this eval run. Use your best judgement." }
    : { decision: "denied", response: "No human is available in this eval run. Continue without it." }, "evals"), 10);
  return { item, wait };
}

export function resolveItem(id: string, r: Resolution, by = "you"): InboxItem | null {
  const cur = db.prepare("SELECT * FROM inbox WHERE id = ?").get(id) as any;
  if (!cur || cur.status !== "pending") return null;
  db.prepare("UPDATE inbox SET status = ?, response = ? WHERE id = ?").run(r.decision, r.response ?? null, id);
  const item = row({ ...cur, status: r.decision, response: r.response ?? null });
  emit(item.squadId, "inbox.resolved", by, { id, decision: r.decision, response: r.response ?? null, kind: item.kind, title: item.title, agent: item.agent, scope: r.data?.scope ?? null });
  waiting.get(id)?.(r);
  waiting.delete(id);
  return item;
}

/** Eval-run items are hidden from your inbox: they were answered automatically. */
export function listInbox(status?: string): (InboxItem & { squadTitle: string | null })[] {
  const base = "SELECT i.*, s.title squad_title FROM inbox i LEFT JOIN squads s ON s.id = i.squad_id WHERE COALESCE(s.kind, 'task') != 'eval'";
  const rows = status
    ? db.prepare(`${base} AND i.status = ? ORDER BY i.ts DESC LIMIT 200`).all(status)
    : db.prepare(`${base} ORDER BY i.ts DESC LIMIT 200`).all();
  return (rows as any[]).map((r) => ({ ...row(r), squadTitle: r.squad_title }));
}

/** Approve every command or file write waiting on you (in one squad, or everywhere). Questions, budgets and connections still need you. */
export function approveAll(squadId?: string): InboxItem[] {
  const rows = (squadId
    ? db.prepare("SELECT id FROM inbox WHERE status = 'pending' AND kind = 'approval' AND squad_id = ? ORDER BY ts").all(squadId)
    : db.prepare("SELECT id FROM inbox WHERE status = 'pending' AND kind = 'approval' ORDER BY ts").all()) as { id: string }[];
  return rows.map((r) => resolveItem(r.id, { decision: "approved", response: "approved with Approve all" })).filter((x): x is InboxItem => !!x);
}

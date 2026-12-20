import { emit } from "./bus.js";
import { db } from "./db.js";

/** Scopes: squad (this project) · workspace (every squad) · preference (yours, every agent).
 *  Kinds: decision · skill (a procedure that worked) · source (indexed knowledge). */
export type Mem = { id: number; squadId: string | null; kind: string; scope: string; status: string; title: string | null; text: string; author: string; ts: number };
const row = (r: any): Mem => ({ id: r.id, squadId: r.squad_id, kind: r.kind ?? "decision", scope: r.scope ?? "squad", status: r.status ?? "active",
  title: r.title, text: r.text, author: r.author, ts: r.ts });

export function addMemory(m: { squadId: string | null; kind?: string; scope?: string; status?: string; title?: string; text: string; author: string }): Mem {
  const kind = m.kind ?? "decision", scope = m.scope ?? (m.squadId ? "squad" : "workspace");
  // Agents may propose workspace-wide rules; they apply once you accept them.
  const status = m.status ?? (scope !== "squad" && m.author !== "you" ? "proposed" : "active");
  const r = db.prepare("INSERT INTO memory (squad_id, text, author, ts, kind, scope, status, title) VALUES (?,?,?,?,?,?,?,?)")
    .run(m.squadId, m.text, m.author, Date.now(), kind, scope, status, m.title ?? null);
  const mem = getMemory(Number(r.lastInsertRowid))!;
  emit(m.squadId ?? "_system", "memory.added", m.author, { memory: mem, text: m.text });
  return mem;
}
export const getMemory = (id: number) => { const r = db.prepare("SELECT * FROM memory WHERE id = ?").get(id); return r ? row(r) : undefined; };

export function listMemory(squadId?: string): Mem[] {
  const rows = squadId
    ? db.prepare("SELECT * FROM memory WHERE squad_id = ? OR scope != 'squad' ORDER BY id DESC").all(squadId)
    : db.prepare("SELECT * FROM memory ORDER BY id DESC LIMIT 500").all();
  return (rows as any[]).map(row);
}
export function updateMemory(id: number, patch: { text?: string; status?: string; title?: string }) {
  const cur = getMemory(id);
  if (!cur) return;
  db.prepare("UPDATE memory SET text = ?, status = ?, title = ? WHERE id = ?").run(patch.text ?? cur.text, patch.status ?? cur.status, patch.title ?? cur.title, id);
  return getMemory(id);
}
export const deleteMemory = (id: number) => db.prepare("DELETE FROM memory WHERE id = ?").run(id);

/** What an agent sees from read_memory: active rules for this squad + workspace + your preferences,
 *  and knowledge sources matching the query (by keyword, not pasted wholesale). */
export function memoryFor(squadId: string, query?: string): string {
  const active = listMemory(squadId).filter((m) => m.status === "active");
  const rules = active.filter((m) => m.kind !== "source").reverse();
  const lines = rules.map((m) => `- [${m.scope === "preference" ? "user preference" : m.kind}${m.scope === "workspace" ? ", workspace" : ""}] ${m.title ? m.title + ": " : ""}${m.text} (${m.author})`);
  const sources = active.filter((m) => m.kind === "source");
  if (sources.length) {
    const words = (query ?? "").toLowerCase().split(/\W+/).filter((w) => w.length > 2);
    const hits = sources.map((s) => {
      const paras = s.text.split(/\n{2,}/);
      const scored = paras.map((p) => ({ p, n: words.reduce((c, w) => c + (p.toLowerCase().includes(w) ? 1 : 0), 0) })).filter((x) => x.n).sort((a, b) => b.n - a.n);
      return { s, top: scored.slice(0, 3).map((x) => x.p.slice(0, 800)) };
    }).filter((h) => h.top.length);
    lines.push("", `Knowledge sources: ${sources.map((s) => s.title ?? "untitled").join(", ")}${query ? "" : " (pass a query to search them)"}`);
    for (const h of hits) lines.push(`From ${h.s.title}:`, ...h.top.map((t) => `> ${t.replace(/\n/g, "\n> ")}`));
  }
  return lines.join("\n") || "(no decisions yet)";
}

export function memoryScopes(squadId?: string) {
  const c = (sql: string, ...a: any[]) => (db.prepare(sql).get(...a) as any).n as number;
  return {
    squad: squadId ? c("SELECT COUNT(*) n FROM memory WHERE squad_id = ? AND scope = 'squad'", squadId) : 0,
    workspace: c("SELECT COUNT(*) n FROM memory WHERE scope = 'workspace'"),
    preference: c("SELECT COUNT(*) n FROM memory WHERE scope = 'preference'"),
    sources: c("SELECT COUNT(*) n FROM memory WHERE kind = 'source'"),
  };
}

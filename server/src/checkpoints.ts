import fs from "node:fs";
import path from "node:path";
import { emit } from "./bus.js";
import { config } from "./config.js";
import { db, uid } from "./db.js";
import { workspaceDir } from "./sandbox.js";

/** Snapshots of a squad's workspace files at milestones (plan ready, each task done).
 *  Restoring puts the files back; the event history is kept for the audit trail. */
const dirOf = (id: string) => path.join(path.dirname(config.workspacesDir), "checkpoints", id);
const skip = (src: string) => !/[\\/](node_modules|\.git)([\\/]|$)/.test(src);

export function snapshot(squadId: string, label: string) {
  const id = uid("cp");
  const src = workspaceDir(squadId);
  fs.mkdirSync(dirOf(id), { recursive: true });
  fs.cpSync(src, dirOf(id), { recursive: true, filter: skip });
  let files = 0;
  const count = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? count(path.join(d, e.name)) : files++; };
  count(dirOf(id));
  db.prepare("INSERT INTO checkpoints (id, squad_id, label, files, ts) VALUES (?,?,?,?,?)").run(id, squadId, label, files, Date.now());
  // Keep the newest 20 per squad.
  const old = db.prepare("SELECT id FROM checkpoints WHERE squad_id = ? ORDER BY ts DESC LIMIT -1 OFFSET 20").all(squadId) as any[];
  for (const o of old) { fs.rmSync(dirOf(o.id), { recursive: true, force: true }); db.prepare("DELETE FROM checkpoints WHERE id = ?").run(o.id); }
  emit(squadId, "checkpoint.created", "atlas", { id, label, files });
  return id;
}

export const listCheckpoints = (squadId: string) =>
  db.prepare("SELECT id, label, files, ts FROM checkpoints WHERE squad_id = ? ORDER BY ts").all(squadId) as any[];

export function restore(id: string): boolean {
  const cp = db.prepare("SELECT * FROM checkpoints WHERE id = ?").get(id) as any;
  if (!cp || !fs.existsSync(dirOf(id))) return false;
  const ws = workspaceDir(cp.squad_id);
  for (const e of fs.readdirSync(ws)) if (e !== "node_modules" && e !== ".git") fs.rmSync(path.join(ws, e), { recursive: true, force: true });
  fs.cpSync(dirOf(id), ws, { recursive: true });
  emit(cp.squad_id, "checkpoint.restored", "you", { id, label: cp.label });
  return true;
}

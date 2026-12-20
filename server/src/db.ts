import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });

export const db = new DatabaseSync(config.dbPath);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, squad_id TEXT, type TEXT, actor TEXT, data TEXT);
CREATE INDEX IF NOT EXISTS events_squad ON events(squad_id, id);
CREATE TABLE IF NOT EXISTS squads (id TEXT PRIMARY KEY, title TEXT, brief TEXT, status TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, squad_id TEXT, parent_id TEXT, title TEXT, detail TEXT, agent TEXT,
  stage TEXT, status TEXT, progress INTEGER, created_at INTEGER, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS inbox (id TEXT PRIMARY KEY, squad_id TEXT, kind TEXT, agent TEXT, title TEXT, detail TEXT,
  risk TEXT, status TEXT, response TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, squad_id TEXT, task_id TEXT, agent TEXT, model TEXT,
  input INTEGER, cache_write INTEGER, cache_read INTEGER, output INTEGER, cost REAL, uncached_cost REAL);
CREATE TABLE IF NOT EXISTS connections (name TEXT PRIMARY KEY, url TEXT, token_enc TEXT, status TEXT, requested_by TEXT, reason TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS tool_cache (key TEXT PRIMARY KEY, output TEXT, exit_code INTEGER, ts INTEGER);
CREATE TABLE IF NOT EXISTS memory (id INTEGER PRIMARY KEY AUTOINCREMENT, squad_id TEXT, text TEXT, author TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, data TEXT);
CREATE TABLE IF NOT EXISTS provider_keys (id TEXT PRIMARY KEY, provider TEXT, label TEXT, key_enc TEXT, last4 TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS models (id TEXT PRIMARY KEY, provider TEXT, display_name TEXT, max_input_tokens INTEGER, fetched_at INTEGER);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY AUTOINCREMENT, squad_id TEXT, path TEXT, before TEXT, after TEXT, author TEXT, task_id TEXT, ts INTEGER);
CREATE INDEX IF NOT EXISTS files_squad ON files(squad_id, path);
CREATE TABLE IF NOT EXISTS review_comments (id TEXT PRIMARY KEY, squad_id TEXT, path TEXT, line INTEGER, author TEXT, text TEXT, status TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS checkpoints (id TEXT PRIMARY KEY, squad_id TEXT, label TEXT, files INTEGER, ts INTEGER);
CREATE TABLE IF NOT EXISTS automations (id TEXT PRIMARY KEY, data TEXT, enabled INTEGER, last_run INTEGER, runs INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS eval_cases (id TEXT PRIMARY KEY, agent TEXT, title TEXT, brief TEXT, checks TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS eval_runs (id TEXT PRIMARY KEY, batch TEXT, ts INTEGER, agent TEXT, version INTEGER, case_id TEXT, squad_id TEXT,
  score REAL, checks TEXT, needed_human INTEGER, cost REAL, steps INTEGER, status TEXT);
CREATE TABLE IF NOT EXISTS skills (id TEXT PRIMARY KEY, name TEXT, description TEXT, repo TEXT, path TEXT, source_url TEXT, files TEXT, stars INTEGER, installs INTEGER, sha TEXT, installed_at INTEGER);
CREATE TABLE IF NOT EXISTS agent_versions (agent_id TEXT, version INTEGER, data TEXT, ts INTEGER, PRIMARY KEY (agent_id, version));
`);

/** Additive migrations for databases created by older builds. */
function addColumn(table: string, col: string, decl: string) {
  const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`);
}
addColumn("squads", "kind", "TEXT DEFAULT 'task'");
addColumn("squads", "origin", "TEXT");
addColumn("squads", "paused", "INTEGER DEFAULT 0");
addColumn("squads", "review", "TEXT");
addColumn("memory", "kind", "TEXT DEFAULT 'decision'");
addColumn("memory", "scope", "TEXT DEFAULT 'squad'");
addColumn("memory", "status", "TEXT DEFAULT 'active'");
addColumn("memory", "title", "TEXT");
addColumn("connections", "access", "TEXT");

export const json = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== "string") return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
};
export const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;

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
`);

export const json = <T>(s: unknown, fallback: T): T => {
  if (typeof s !== "string") return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
};
export const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 10)}`;

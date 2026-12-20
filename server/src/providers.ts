import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";
import { db, uid } from "./db.js";
import { decrypt, encrypt } from "./secrets.js";

/** Provider keys the user adds from Settings → Models & keys.
 *  Anthropic is implemented; add another provider by implementing ModelClient in model.ts
 *  and a fetchModels branch here. */
export type Provider = "anthropic";
export interface ProviderKey { id: string; provider: Provider; label: string; last4: string; createdAt: number }

export function listKeys(): ProviderKey[] {
  return (db.prepare("SELECT id, provider, label, last4, created_at FROM provider_keys ORDER BY created_at DESC").all() as any[])
    .map((r) => ({ id: r.id, provider: r.provider, label: r.label, last4: r.last4, createdAt: r.created_at }));
}

export function addKey(provider: Provider, label: string, key: string): ProviderKey {
  const k: ProviderKey = { id: uid("key"), provider, label: label || provider, last4: key.slice(-4), createdAt: Date.now() };
  db.prepare("INSERT INTO provider_keys (id, provider, label, key_enc, last4, created_at) VALUES (?,?,?,?,?,?)")
    .run(k.id, provider, k.label, encrypt(key), k.last4, k.createdAt);
  return k;
}

export function deleteKey(id: string) { db.prepare("DELETE FROM provider_keys WHERE id = ?").run(id); }

function storedKey(provider: Provider): string | null {
  const r = db.prepare("SELECT key_enc FROM provider_keys WHERE provider = ? ORDER BY created_at DESC LIMIT 1").get(provider) as any;
  return r ? decrypt(r.key_enc) : null;
}

/** Which credentials will run the agents. A key saved in the UI wins over the environment. */
export function credentialSource(): "ui-key" | "env" | "mock" {
  if (config.forceMock) return "mock";
  if (storedKey("anthropic")) return "ui-key";
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || config.forceLive) return "env";
  return "mock";
}

let cached: { src: string; client: Anthropic } | null = null;
export function anthropicClient(): Anthropic {
  const key = storedKey("anthropic");
  const src = key ? `ui:${key.slice(-6)}` : "env";
  if (!cached || cached.src !== src) {
    // Zero-arg client resolves ANTHROPIC_API_KEY or an `ant auth login` profile.
    cached = { src, client: key ? new Anthropic({ apiKey: key }) : new Anthropic() };
  }
  return cached.client;
}

/** Fetch the models this key can use and store them for the model pickers. */
export async function fetchModels() {
  const client = anthropicClient();
  const found: { id: string; display_name: string; max_input_tokens: number | null }[] = [];
  for await (const m of client.models.list()) {
    found.push({ id: m.id, display_name: m.display_name, max_input_tokens: (m as any).max_input_tokens ?? null });
  }
  const ins = db.prepare(`INSERT INTO models (id, provider, display_name, max_input_tokens, fetched_at) VALUES (?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name, max_input_tokens = excluded.max_input_tokens, fetched_at = excluded.fetched_at`);
  for (const m of found) ins.run(m.id, "anthropic", m.display_name, m.max_input_tokens, Date.now());
  return listModels();
}

export function listModels() {
  return (db.prepare("SELECT id, provider, display_name, max_input_tokens, fetched_at FROM models ORDER BY id").all() as any[])
    .map((r) => ({ id: r.id, provider: r.provider, displayName: r.display_name, maxInputTokens: r.max_input_tokens, fetchedAt: r.fetched_at }));
}

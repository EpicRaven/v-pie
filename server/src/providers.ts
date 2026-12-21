import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config.js";
import { db, uid } from "./db.js";
import { presetOf, type ProviderKind } from "./provider-catalog.js";
import { decrypt, encrypt } from "./secrets.js";

/** Model providers you add from Models & Keys. Anthropic models keep their plain ids ("claude-…");
 *  models from any other provider are stored as "<providerId>:<model>" so two providers can offer
 *  the same model name. Keys are encrypted at rest and never returned. */
for (const [col, decl] of [["kind", "TEXT DEFAULT 'anthropic'"], ["base_url", "TEXT"], ["price_in", "REAL"], ["price_out", "REAL"], ["preset", "TEXT"]]) {
  try { db.exec(`ALTER TABLE provider_keys ADD COLUMN ${col} ${decl}`); } catch { /* exists */ }
}

export type Provider = string; // preset id
export interface ProviderKey { id: string; provider: Provider; preset: string; kind: ProviderKind; label: string; baseUrl: string | null; last4: string;
  priceIn: number | null; priceOut: number | null; createdAt: number; models: number }

const rowToKey = (r: any): ProviderKey => ({ id: r.id, provider: r.provider, preset: r.preset ?? r.provider, kind: (r.kind ?? "anthropic") as ProviderKind, label: r.label,
  baseUrl: r.base_url ?? null, last4: r.last4, priceIn: r.price_in ?? null, priceOut: r.price_out ?? null, createdAt: r.created_at,
  models: (db.prepare("SELECT COUNT(*) n FROM models WHERE provider = ?").get(r.kind === "anthropic" || !r.kind ? "anthropic" : r.id) as any).n });

export const listKeys = (): ProviderKey[] => (db.prepare("SELECT * FROM provider_keys ORDER BY created_at DESC").all() as any[]).map(rowToKey);
export const getProvider = (id: string) => { const r = db.prepare("SELECT * FROM provider_keys WHERE id = ?").get(id); return r ? rowToKey(r) : undefined; };
const keyOf = (id: string): string => { const r = db.prepare("SELECT key_enc FROM provider_keys WHERE id = ?").get(id) as any; return r?.key_enc ? decrypt(r.key_enc) : ""; };

export interface AddProvider { provider?: string; preset?: string; label?: string; key?: string; baseUrl?: string; priceIn?: number | null; priceOut?: number | null }
export function addKey(i: AddProvider | Provider, label?: string, key?: string): ProviderKey {
  const a: AddProvider = typeof i === "string" ? { preset: i, label, key } : i;
  const presetId = a.preset ?? a.provider ?? "anthropic";
  const p = presetOf(presetId);
  if (!p) throw new Error(`unknown provider "${presetId}"`);
  const k = (a.key ?? "").trim();
  if (p.needsKey && k.length < 8) throw new Error(`${p.name} needs an API key`);
  const base = (a.baseUrl ?? p.baseUrl).trim().replace(/\/+$/, "");
  if (p.kind !== "anthropic") {
    let u: URL; try { u = new URL(base); } catch { throw new Error("base URL is not a valid URL"); }
    if (!/^https?:$/.test(u.protocol) || /YOUR-RESOURCE/.test(base)) throw new Error("set the base URL for this provider");
    // Keys go only over https, except to this computer (Ollama, LM Studio…).
    if (u.protocol === "http:" && k && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) throw new Error("use https to send a key to a remote server");
  }
  const price = (v: unknown) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Math.max(0, Number(v)));
  const id = uid("key");
  db.prepare("INSERT INTO provider_keys (id, provider, label, key_enc, last4, created_at, kind, base_url, price_in, price_out, preset) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .run(id, presetId, (a.label || p.name).slice(0, 60), k ? encrypt(k) : "", k ? k.slice(-4) : "", Date.now(), p.kind, p.kind === "anthropic" ? null : base,
      price(a.priceIn) ?? (p.group === "Run locally" ? 0 : null), price(a.priceOut) ?? (p.group === "Run locally" ? 0 : null), presetId);
  return getProvider(id)!;
}

export function deleteKey(id: string) {
  const p = getProvider(id);
  db.prepare("DELETE FROM provider_keys WHERE id = ?").run(id);
  if (p && p.kind !== "anthropic") db.prepare("DELETE FROM models WHERE provider = ?").run(id);
}

function storedAnthropicKey(): string | null {
  const r = db.prepare("SELECT key_enc FROM provider_keys WHERE COALESCE(kind,'anthropic') = 'anthropic' ORDER BY created_at DESC LIMIT 1").get() as any;
  return r?.key_enc ? decrypt(r.key_enc) : null;
}
export const hasAnthropic = () => !config.forceMock && (!!storedAnthropicKey() || !!process.env.ANTHROPIC_API_KEY || !!process.env.ANTHROPIC_AUTH_TOKEN || config.forceLive);
/** Claude models can run (or the demo is on, which scripts them). False only when you run on other providers alone. */
export const claudeUsable = () => config.forceMock || hasAnthropic() || credentialSource() === "mock";
const otherProviders = () => (db.prepare("SELECT COUNT(*) n FROM provider_keys WHERE COALESCE(kind,'anthropic') != 'anthropic'").get() as any).n > 0;

/** Which credentials will run the agents. A key saved in the UI wins over the environment. */
export function credentialSource(): "ui-key" | "env" | "mock" {
  if (config.forceMock) return "mock";
  if (storedAnthropicKey() || otherProviders()) return "ui-key";
  if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || config.forceLive) return "env";
  return "mock";
}

let cached: { src: string; client: Anthropic } | null = null;
export function anthropicClient(): Anthropic {
  const key = storedAnthropicKey();
  const src = key ? `ui:${key.slice(-6)}` : "env";
  if (!cached || cached.src !== src) {
    // Zero-arg client resolves ANTHROPIC_API_KEY or an `ant auth login` profile.
    cached = { src, client: key ? new Anthropic({ apiKey: key }) : new Anthropic() };
  }
  return cached.client;
}

/** Where a model id runs. Plain ids are Anthropic models. */
export type RemoteRoute = { kind: "openai" | "anthropic-compatible"; model: string; provider: ProviderKey; key: string; tokensParam: string };
export type Route = { kind: "anthropic"; model: string } | RemoteRoute;
export function routeFor(modelRef: string): Route {
  const i = modelRef.indexOf(":");
  if (i < 0 || !modelRef.startsWith("key_")) return { kind: "anthropic", model: modelRef };
  const provider = getProvider(modelRef.slice(0, i));
  if (!provider) throw new Error(`The provider for model "${modelRef.slice(i + 1)}" was removed. Pick another model for this agent in Models & Keys.`);
  return { kind: provider.kind === "anthropic-compatible" ? "anthropic-compatible" : "openai", model: modelRef.slice(i + 1), provider, key: keyOf(provider.id),
    tokensParam: presetOf(provider.preset)?.tokensParam ?? "max_tokens" };
}
export const isAnthropicModel = (ref: string) => routeFor(ref).kind === "anthropic";
export const compatClient = (r: RemoteRoute) => new Anthropic({ apiKey: r.key || "none", baseURL: r.provider.baseUrl! });

const insModel = () => db.prepare(`INSERT INTO models (id, provider, display_name, max_input_tokens, fetched_at) VALUES (?,?,?,?,?)
  ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name, max_input_tokens = excluded.max_input_tokens, fetched_at = excluded.fetched_at`);

/** Fetch the models a provider offers and store them for the model pickers. No id: every provider. */
export async function fetchModels(providerId?: string) {
  const targets = providerId ? [getProvider(providerId)].filter(Boolean) as ProviderKey[] : listKeys();
  const errors: string[] = [];
  const doAnthropic = !providerId ? hasAnthropic() : targets[0]?.kind === "anthropic";
  if (doAnthropic) {
    try {
      for await (const m of anthropicClient().models.list()) insModel().run(m.id, "anthropic", m.display_name, (m as any).max_input_tokens ?? null, Date.now());
    } catch (e) { errors.push(`Anthropic: ${(e as Error).message}`); }
  }
  for (const p of targets.filter((t) => t.kind !== "anthropic")) {
    try {
      const ids = await listRemoteModels(p);
      for (const m of ids) insModel().run(`${p.id}:${m.id}`, p.id, m.name ?? m.id, m.ctx ?? null, Date.now());
    } catch (e) { errors.push(`${p.label}: ${(e as Error).message}`); }
  }
  if (errors.length && providerId) throw new Error(errors.join("; "));
  return listModels();
}

async function listRemoteModels(p: ProviderKey): Promise<{ id: string; name?: string; ctx?: number }[]> {
  const key = keyOf(p.id);
  if (p.kind === "anthropic-compatible") {
    const out: { id: string; name?: string }[] = [];
    for await (const m of compatClient({ kind: "anthropic-compatible", model: "", provider: p, key, tokensParam: "max_tokens" }).models.list()) out.push({ id: m.id, name: m.display_name });
    return out;
  }
  const r = await fetch(`${p.baseUrl}/models`, { headers: { ...(key ? { authorization: `Bearer ${key}`, "api-key": key } : {}) }, signal: AbortSignal.timeout(20_000) });
  const body: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${body?.error?.message ?? body?.message ?? r.statusText}`);
  const list: any[] = Array.isArray(body) ? body : body.data ?? body.models ?? [];
  return list.map((m) => ({ id: String(m.id ?? m.name ?? "").replace(/^models\//, ""), name: m.display_name ?? m.name, ctx: m.context_length ?? m.context_window ?? m.max_model_len ?? undefined }))
    .filter((m) => m.id).slice(0, 2000);
}

/** For providers without a model list (or a model missing from it). */
export function addModelManually(providerId: string, model: string) {
  const p = getProvider(providerId);
  if (!p || p.kind === "anthropic") throw new Error("pick a non-Anthropic provider");
  if (!/^[\w./:@+-]{1,200}$/.test(model)) throw new Error("model id has unexpected characters");
  insModel().run(`${p.id}:${model}`, p.id, model, null, Date.now());
  return listModels();
}

export function setProviderPrices(id: string, priceIn: number | null, priceOut: number | null) {
  db.prepare("UPDATE provider_keys SET price_in = ?, price_out = ? WHERE id = ?").run(priceIn, priceOut, id);
  return getProvider(id);
}
export function priceFor(modelRef: string): { in: number; out: number; read: number } | null {
  if (!modelRef.startsWith("key_")) return null;
  const p = getProvider(modelRef.slice(0, modelRef.indexOf(":")));
  if (!p || p.priceIn === null || p.priceOut === null) return null;
  return { in: p.priceIn, out: p.priceOut, read: p.priceIn / 2 };
}

export function listModels() {
  const names = new Map(listKeys().map((k) => [k.id, k.label]));
  return (db.prepare("SELECT id, provider, display_name, max_input_tokens, fetched_at FROM models ORDER BY provider, id").all() as any[])
    .map((r) => ({ id: r.id, provider: r.provider, providerLabel: r.provider === "anthropic" ? "Anthropic" : names.get(r.provider) ?? r.provider,
      displayName: r.display_name, maxInputTokens: r.max_input_tokens, fetchedAt: r.fetched_at }));
}

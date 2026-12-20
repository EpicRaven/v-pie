import crypto from "node:crypto";
import { config } from "./config.js";
import { db, json } from "./db.js";
import { upsertConnection } from "./connections.js";
import { decrypt, encrypt } from "./secrets.js";
import { audit, getSetting, setSetting } from "./settings.js";

/** Sign in to a remote MCP server the way the MCP authorization spec describes (OAuth 2.1):
 *  1. ask the server; a 401 points to its protected-resource metadata, which names the authorization server
 *  2. register V-Pie with that authorization server (dynamic client registration), once per server
 *  3. open its sign-in page in your browser (authorization code + PKCE)
 *  4. it redirects back to V-Pie on 127.0.0.1, V-Pie swaps the code for a token, stores it encrypted, and refreshes it
 *  Servers without dynamic registration (GitHub's, for one) get a link to the page where you create a token instead. */

const TOKEN_PAGES: Record<string, string> = {
  github: "https://github.com/settings/personal-access-tokens/new",
  stripe: "https://dashboard.stripe.com/apikeys",
  linear: "https://linear.app/settings/account/security",
  notion: "https://www.notion.so/profile/integrations",
  slack: "https://api.slack.com/apps",
  sentry: "https://sentry.io/settings/account/api/auth-tokens/",
  supabase: "https://supabase.com/dashboard/account/tokens",
  vercel: "https://vercel.com/account/settings/tokens",
  cloudflare: "https://dash.cloudflare.com/profile/api-tokens",
  hubspot: "https://app.hubspot.com/private-apps",
  atlassian: "https://id.atlassian.com/manage-profile/security/api-tokens",
  figma: "https://www.figma.com/settings",
};
export const tokenPageFor = (name: string, website?: string) => TOKEN_PAGES[Object.keys(TOKEN_PAGES).find((k) => name.toLowerCase().includes(k)) ?? ""] ?? website ?? null;

type Meta = { authorization_endpoint: string; token_endpoint: string; registration_endpoint?: string; scopes_supported?: string[]; code_challenge_methods_supported?: string[] };
interface Pending { name: string; url: string; verifier: string; clientId: string; secret?: string; authMethod: string; tokenEndpoint: string; resource: string; redirect: string; ts: number }
interface Grant { refresh?: string; expiresAt?: number; tokenEndpoint: string; clientId: string; secret?: string; authMethod: string; resource: string }

const pending = new Map<string, Pending>();
const b64url = (b: Buffer) => b.toString("base64url");
const redirectUri = () => `http://127.0.0.1:${config.port}/oauth/callback`;
const get = (u: string, init?: RequestInit) => fetch(u, { ...init, signal: AbortSignal.timeout(15_000), headers: { accept: "application/json", "user-agent": "v-pie", ...(init?.headers ?? {}) } });

/** RFC 8414 / OIDC: try the path-aware well-known URLs first, then the root ones. */
async function authServerMeta(issuer: string): Promise<Meta | null> {
  const u = new URL(issuer), p = u.pathname.replace(/\/$/, "");
  for (const c of [`${u.origin}/.well-known/oauth-authorization-server${p}`, `${u.origin}/.well-known/openid-configuration${p}`,
    ...(p ? [`${u.origin}${p}/.well-known/openid-configuration`, `${u.origin}/.well-known/oauth-authorization-server`] : [])]) {
    try { const r = await get(c); if (r.ok) { const m = await r.json() as Meta; if (m.authorization_endpoint && m.token_endpoint) return m; } } catch { /* next */ }
  }
  return null;
}

export type StartResult =
  | { mode: "oauth"; authorizeUrl: string; state: string }
  | { mode: "token"; tokenUrl: string | null; reason: string }
  | { mode: "open"; reason: string };

/** Work out how this server signs in, and start the browser flow when it can. */
export async function startAuth(name: string, url: string, website?: string): Promise<StartResult> {
  const target = new URL(url);
  if (target.protocol !== "https:" && target.hostname !== "127.0.0.1" && target.hostname !== "localhost") throw new Error("MCP servers must use https");
  // 1. Probe: an MCP initialize without a token. 401 + WWW-Authenticate means OAuth; 2xx means no sign-in needed.
  let www = "", status = 0;
  try {
    const r = await fetch(url, { method: "POST", signal: AbortSignal.timeout(15_000),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "v-pie" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "V-Pie", version: "0.3" } } }) });
    status = r.status; www = r.headers.get("www-authenticate") ?? "";
    await r.body?.cancel();
  } catch (e) { throw new Error(`could not reach ${target.host}: ${(e as Error).message}`); }
  if (status >= 200 && status < 300) return { mode: "open", reason: "This server doesn't ask for sign-in." };

  // 2. Protected resource metadata → authorization server.
  const prmUrl = www.match(/resource_metadata="([^"]+)"/)?.[1];
  let prm: any = null;
  for (const c of [prmUrl, `${target.origin}/.well-known/oauth-protected-resource${target.pathname.replace(/\/$/, "")}`, `${target.origin}/.well-known/oauth-protected-resource`].filter(Boolean) as string[]) {
    try { const r = await get(c); if (r.ok) { prm = await r.json(); break; } } catch { /* next */ }
  }
  const issuer = prm?.authorization_servers?.[0] ?? target.origin;
  const meta = await authServerMeta(issuer);
  if (!meta) return { mode: "token", tokenUrl: tokenPageFor(name, website), reason: "This server takes an access token rather than a browser sign-in." };

  // 3. Client registration, cached per authorization server.
  const regKey = `oauth.client:${new URL(meta.token_endpoint).origin}:${redirectUri()}`;
  let client = getSetting<{ id: string; secret?: string; method: string } | null>(regKey, null);
  if (client?.secret) client = { ...client, secret: decrypt(client.secret) };
  if (!client) {
    if (!meta.registration_endpoint) return { mode: "token", tokenUrl: tokenPageFor(name, website),
      reason: `${new URL(meta.authorization_endpoint).host} doesn't let apps register themselves, so paste a token from your account instead.` };
    const r = await get(meta.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "V-Pie", redirect_uris: [redirectUri()], grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"], token_endpoint_auth_method: "none", application_type: "native" }) });
    if (!r.ok) return { mode: "token", tokenUrl: tokenPageFor(name, website), reason: `Registration was refused (HTTP ${r.status}); paste a token instead.` };
    const reg = await r.json() as any;
    client = { id: reg.client_id, secret: reg.client_secret, method: reg.token_endpoint_auth_method ?? (reg.client_secret ? "client_secret_post" : "none") };
    setSetting(regKey, { ...client, secret: client.secret ? encrypt(client.secret) : undefined });
  }

  // 4. PKCE + state, then the authorization URL to open in the browser.
  const verifier = b64url(crypto.randomBytes(32)), state = b64url(crypto.randomBytes(18));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  const resource = prm?.resource ?? url;
  for (const [k, v] of pending) if (Date.now() - v.ts > 10 * 60_000) pending.delete(k);
  pending.set(state, { name, url, verifier, clientId: client.id, secret: client.secret, authMethod: client.method, tokenEndpoint: meta.token_endpoint, resource, redirect: redirectUri(), ts: Date.now() });
  const a = new URL(meta.authorization_endpoint);
  const scopes: string[] = prm?.scopes_supported ?? [];
  Object.entries({ response_type: "code", client_id: client.id, redirect_uri: redirectUri(), code_challenge: challenge, code_challenge_method: "S256", state, resource,
    ...(scopes.length ? { scope: scopes.join(" ") } : {}) }).forEach(([k, v]) => a.searchParams.set(k, v));
  return { mode: "oauth", authorizeUrl: a.toString(), state };
}

async function tokenRequest(g: Pick<Grant, "tokenEndpoint" | "clientId" | "secret" | "authMethod" | "resource">, body: Record<string, string>) {
  const form = new URLSearchParams({ ...body, resource: g.resource, client_id: g.clientId });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (g.secret && g.authMethod === "client_secret_basic") headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(g.clientId)}:${encodeURIComponent(g.secret)}`).toString("base64")}`;
  else if (g.secret) form.set("client_secret", g.secret);
  const r = await get(g.tokenEndpoint, { method: "POST", headers, body: form });
  const t = await r.json().catch(() => ({})) as any;
  if (!r.ok || !t.access_token) throw new Error(t.error_description ?? t.error ?? `token endpoint returned HTTP ${r.status}`);
  return t as { access_token: string; refresh_token?: string; expires_in?: number };
}

function saveGrant(name: string, g: Grant) { setSetting(`oauth.grant:${name.toLowerCase()}`, encrypt(JSON.stringify(g))); }
function loadGrant(name: string): Grant | null { const v = getSetting<string | null>(`oauth.grant:${name.toLowerCase()}`, null); return v ? json<Grant | null>(decrypt(v), null) : null; }
export const hasGrant = (name: string) => !!getSetting<string | null>(`oauth.grant:${name.toLowerCase()}`, null);

/** The browser lands here after you approve. Returns the connection name. */
export async function finishAuth(state: string, code: string): Promise<string> {
  const p = pending.get(state);
  pending.delete(state);
  if (!p || Date.now() - p.ts > 10 * 60_000) throw new Error("This sign-in link expired or was already used. Start again from V-Pie.");
  const t = await tokenRequest(p, { grant_type: "authorization_code", code, redirect_uri: p.redirect, code_verifier: p.verifier });
  upsertConnection(p.name, "connected", "you", "Signed in with OAuth", p.url, t.access_token);
  saveGrant(p.name, { refresh: t.refresh_token, expiresAt: t.expires_in ? Date.now() + t.expires_in * 1000 : undefined,
    tokenEndpoint: p.tokenEndpoint, clientId: p.clientId, secret: p.secret, authMethod: p.authMethod, resource: p.resource });
  audit("connection.oauth", "you", { name: p.name });
  return p.name;
}

/** Before agents call the model: refresh any OAuth token that expires within two minutes. */
export async function refreshExpiring() {
  const rows = db.prepare("SELECT key FROM settings WHERE key LIKE 'oauth.grant:%'").all() as any[];
  for (const { key } of rows) {
    const name = key.slice("oauth.grant:".length), g = loadGrant(name);
    if (!g?.refresh || !g.expiresAt || g.expiresAt - Date.now() > 120_000) continue;
    try {
      const t = await tokenRequest(g, { grant_type: "refresh_token", refresh_token: g.refresh });
      upsertConnection(name, "connected", "you", "Signed in with OAuth", undefined, t.access_token);
      saveGrant(name, { ...g, refresh: t.refresh_token ?? g.refresh, expiresAt: t.expires_in ? Date.now() + t.expires_in * 1000 : undefined });
    } catch (e) { audit("connection.refresh_failed", "plug", { name, error: (e as Error).message }); }
  }
}

export const forgetGrant = (name: string) => db.prepare("DELETE FROM settings WHERE key = ?").run(`oauth.grant:${name.toLowerCase()}`);

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const callbackPage = (ok: boolean, msg: string) => `<!doctype html><meta charset="utf-8"><title>V-Pie</title>
<body style="font-family:system-ui,sans-serif;background:#FAFAFA;display:grid;place-items:center;height:100vh;margin:0;color:#18181B">
<div style="background:#fff;border:1px solid #E4E4E7;border-radius:14px;padding:32px 36px;max-width:420px;text-align:center">
<div style="width:44px;height:44px;border-radius:50%;margin:0 auto 14px;display:grid;place-items:center;font-size:22px;background:${ok ? "#ECFDF5;color:#047857" : "#FEF2F2;color:#B91C1C"}">${ok ? "✓" : "!"}</div>
<h2 style="margin:0 0 8px;font-size:18px">${ok ? "Connected" : "Sign-in didn't finish"}</h2><p style="margin:0;color:#52525B;font-size:14px;line-height:1.5">${esc(msg)}</p></div>
<script>setTimeout(()=>window.close(),${ok ? 1800 : 60000})</script></body>`;

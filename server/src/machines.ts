import crypto from "node:crypto";
import { spawn } from "node:child_process";
import os from "node:os";
import ssh2 from "ssh2";
import { db, json } from "./db.js";
import { checkCommand, type Autonomy, type Decision } from "./policy.js";
import { decrypt, encrypt } from "./secrets.js";
import { audit, getSetting, setSetting } from "./settings.js";

/** Remote machines: computers V-Pie's agents can reach over SSH.
 *  - Credentials (private key / password) are encrypted at rest and never returned by the API.
 *  - The host key is pinned: the first connection shows its fingerprint, you trust it, and any
 *    later connection to a host presenting a different key is refused.
 *  - A squad may only use machines granted to it (by an automation) or marked "any squad".
 *  - Every command goes through the workspace policy plus the machine's own mode. */
const { Client } = ssh2;

/** local = the computer V-Pie runs on (your desktop): commands run directly, no SSH server needed. */
export type MachineAuth = "agent" | "key" | "password" | "local";
/** ask: every command waits for you · safe: read-only commands run, the rest ask · auto: runs all but high-risk. */
export type MachineMode = "ask" | "safe" | "auto";
export interface Machine {
  id: string; label: string; host: string; port: number; user: string; auth: MachineAuth;
  hostKey: string | null; mode: MachineMode; everywhere: boolean; publicKey?: string | null;
  lastSeen: number | null; lastError: string | null; os: string | null; createdAt: number; hasSecret: boolean;
}

db.exec("CREATE TABLE IF NOT EXISTS machines (id TEXT PRIMARY KEY, data TEXT, secret_enc TEXT, created_at INTEGER)");

const row = (r: any): Machine => ({ ...json<any>(r.data, {}), id: r.id, createdAt: r.created_at, hasSecret: !!r.secret_enc });
export const getMachine = (id: string) => { const r = db.prepare("SELECT * FROM machines WHERE id = ?").get(id); return r ? row(r) : undefined; };
export const listMachines = () => (db.prepare("SELECT * FROM machines ORDER BY created_at").all() as any[]).map(row);
const secretOf = (id: string): { key?: string; passphrase?: string; password?: string } => {
  const r = db.prepare("SELECT secret_enc FROM machines WHERE id = ?").get(id) as any;
  return r?.secret_enc ? json(decrypt(r.secret_enc), {}) : {};
};
function write(m: Omit<Machine, "createdAt" | "hasSecret"> & { createdAt?: number }, secret?: Record<string, string> | null) {
  const { id, createdAt, ...data } = m;
  const prev = db.prepare("SELECT secret_enc, created_at FROM machines WHERE id = ?").get(id) as any;
  const enc = secret === undefined ? prev?.secret_enc ?? null : secret && Object.values(secret).some(Boolean) ? encrypt(JSON.stringify(secret)) : null;
  db.prepare(`INSERT INTO machines (id, data, secret_enc, created_at) VALUES (?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET data = excluded.data, secret_enc = excluded.secret_enc`).run(id, JSON.stringify(data), enc, prev?.created_at ?? createdAt ?? Date.now());
  return getMachine(id)!;
}

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
export interface MachineInput { id: string; label?: string; host: string; port?: number; user: string; auth: MachineAuth;
  privateKey?: string; passphrase?: string; password?: string; generateKey?: boolean; mode?: MachineMode; everywhere?: boolean }

export function saveMachine(i: MachineInput): Machine {
  if (!NAME.test(i.id ?? "")) throw new Error("name: lowercase letters, digits and dashes");
  if (i.auth === "local") {
    const prev = getMachine(i.id);
    const m = write({ id: i.id, label: (i.label || `This computer (${os.hostname()})`).slice(0, 60), host: "localhost", port: 0, user: os.userInfo().username, auth: "local",
      hostKey: "local", mode: i.mode ?? prev?.mode ?? "ask", everywhere: i.everywhere ?? prev?.everywhere ?? false,
      lastSeen: prev?.lastSeen ?? null, lastError: null, os: `${os.type()} ${os.release()} ${os.arch()}`, publicKey: null }, null);
    audit(prev ? "machine.updated" : "machine.added", "you", { id: m.id, host: "this computer", auth: "local", mode: m.mode });
    return m;
  }
  if (!/^[\w.:-]+$/.test(i.host ?? "") || i.host.length > 253) throw new Error("host: a hostname or IP address");
  if (!/^[a-z_][\w.-]{0,31}$/i.test(i.user ?? "")) throw new Error("user: a login name");
  const port = Number(i.port ?? 22); if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("port: 1–65535");
  if (!["agent", "key", "password"].includes(i.auth)) throw new Error("auth: agent, key, password or local");
  const prev = getMachine(i.id);
  let secret: Record<string, string> | null | undefined;
  let publicKey = i.auth === "key" ? prev?.publicKey ?? null : null;
  if (i.auth === "key" && i.generateKey) {
    const kp = ssh2.utils.generateKeyPairSync("ed25519", { comment: `v-pie@${i.id}` });
    secret = { key: kp.private, passphrase: "" }; publicKey = kp.public.trim();
  } else if (i.auth === "key" && i.privateKey) {
    publicKey = null;
    try { const k = ssh2.utils.parseKey(i.privateKey, i.passphrase || undefined); if (k instanceof Error) throw k; }
    catch (e) { throw new Error(`private key: ${(e as Error).message}`); }
    secret = { key: i.privateKey, passphrase: i.passphrase ?? "" };
  } else if (i.auth === "password" && i.password) secret = { password: i.password };
  else if (i.auth === "agent") secret = null;
  else if (!prev?.hasSecret || prev.auth !== i.auth) throw new Error(i.auth === "key" ? "paste a private key" : "enter the password");
  // Changing where it points un-trusts the host key.
  const moved = prev && (prev.host !== i.host || prev.port !== port);
  const m = write({ id: i.id, label: (i.label || i.id).slice(0, 60), host: i.host, port, user: i.user, auth: i.auth,
    hostKey: moved ? null : prev?.hostKey ?? null, mode: i.mode ?? prev?.mode ?? "ask", everywhere: i.everywhere ?? prev?.everywhere ?? false,
    lastSeen: prev?.lastSeen ?? null, lastError: null, os: prev?.os ?? null, publicKey }, secret);
  audit(prev ? "machine.updated" : "machine.added", "you", { id: m.id, host: `${m.user}@${m.host}:${m.port}`, auth: m.auth, mode: m.mode });
  return m;
}
export function updateMachine(id: string, p: { mode?: MachineMode; everywhere?: boolean; label?: string }) {
  const m = getMachine(id); if (!m) return undefined;
  if (p.mode && !["ask", "safe", "auto"].includes(p.mode)) throw new Error("mode: ask, safe or auto");
  const next = write({ ...m, ...(p.mode && { mode: p.mode }), ...(p.everywhere !== undefined && { everywhere: !!p.everywhere }), ...(p.label && { label: p.label.slice(0, 60) }) });
  audit("machine.updated", "you", { id, ...p });
  return next;
}
export function deleteMachine(id: string) { db.prepare("DELETE FROM machines WHERE id = ?").run(id); audit("machine.removed", "you", { id }); }

export const fingerprint = (key: Buffer) => "SHA256:" + crypto.createHash("sha256").update(key).digest("base64").replace(/=+$/, "");

type Conn = InstanceType<typeof Client>;
/** Connect; if the machine isn't trusted yet, only a fingerprint probe is allowed. */
function connect(m: Machine, opts: { probe?: boolean; timeoutMs?: number } = {}): Promise<{ c: Conn; fp: string }> {
  return new Promise((resolve, reject) => {
    const c = new Client(); let fp = "";
    const s = secretOf(m.id);
    c.on("ready", () => resolve({ c, fp })).on("error", (e) => reject(e));
    try {
      c.connect({
        host: m.host, port: m.port, username: m.user, readyTimeout: opts.timeoutMs ?? 15_000, keepaliveInterval: 10_000,
        ...(m.auth === "agent" ? { agent: process.env.SSH_AUTH_SOCK } : m.auth === "key" ? { privateKey: s.key, passphrase: s.passphrase || undefined } : { password: s.password }),
        hostVerifier: (key: Buffer) => { fp = fingerprint(key); return opts.probe ? (!m.hostKey || m.hostKey === fp) : m.hostKey === fp; },
      });
    } catch (e) { reject(e); }
  }).then((r: any) => r, (e: Error) => {
    if (/verification failed/i.test(e.message)) throw new Error(m.hostKey ? `host key changed: the machine no longer matches the fingerprint you trusted (${m.hostKey}). If you reinstalled it, remove and re-add it.` : "host key not trusted yet");
    if (m.auth === "agent" && !process.env.SSH_AUTH_SOCK) throw new Error("no SSH agent is running for V-Pie (SSH_AUTH_SOCK is unset). Use a key instead.");
    throw e;
  });
}

function execOn(c: Conn, cmd: string, timeoutMs: number, cap = 64_000): Promise<{ exitCode: number; output: string }> {
  return new Promise((resolve) => {
    let out = "", done = false;
    const finish = (code: number, extra = "") => { if (done) return; done = true; clearTimeout(t); c.end(); resolve({ exitCode: code, output: (out.length > cap ? out.slice(-cap) : out) + extra }); };
    const t = setTimeout(() => finish(124, `\n[timed out after ${timeoutMs / 1000}s]`), timeoutMs);
    c.exec(cmd, (err, stream) => {
      if (err) return finish(255, err.message);
      stream.on("data", (d: Buffer) => { out += d.toString("utf8"); if (out.length > cap * 2) out = out.slice(-cap); })
        .on("close", (code: number | null) => finish(code ?? 0));
      stream.stderr.on("data", (d: Buffer) => { out += d.toString("utf8"); });
    });
  });
}

/** Run on this computer: a login shell in your home folder (cmd.exe on Windows), same cap and timeout as SSH. */
function execLocal(cmd: string, timeoutMs: number, cap = 64_000): Promise<{ exitCode: number; output: string }> {
  return new Promise((resolve) => {
    const win = process.platform === "win32";
    const child = spawn(win ? "cmd.exe" : process.env.SHELL || "/bin/bash", win ? ["/d", "/s", "/c", cmd] : ["-lc", cmd],
      { cwd: os.homedir(), env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined }, windowsHide: true });
    let out = "", done = false;
    const finish = (code: number, extra = "") => { if (done) return; done = true; clearTimeout(t); resolve({ exitCode: code, output: (out.length > cap ? out.slice(-cap) : out) + extra }); };
    const t = setTimeout(() => { child.kill("SIGKILL"); finish(124, `\n[timed out after ${timeoutMs / 1000}s]`); }, timeoutMs);
    const add = (d: Buffer) => { out += d.toString("utf8"); if (out.length > cap * 2) out = out.slice(-cap); };
    child.stdout.on("data", add); child.stderr.on("data", add);
    child.on("error", (e) => finish(127, e.message));
    child.on("close", (code) => finish(code ?? 0));
  });
}

/** Probe: connect, report the host key fingerprint and OS. Pins nothing. */
export async function probeMachine(id: string): Promise<{ fingerprint: string; trusted: boolean; os: string | null; error?: string }> {
  const m = getMachine(id); if (!m) throw new Error("no such machine");
  if (m.auth === "local") {
    const r = await execLocal(process.platform === "win32" ? "ver" : "uname -srm", 10_000, 300);
    const osName = r.output.trim() || `${os.type()} ${os.release()}`;
    write({ ...m, os: osName, lastSeen: Date.now(), lastError: r.exitCode ? r.output.trim().slice(0, 200) : null });
    return { fingerprint: "local", trusted: true, os: osName, ...(r.exitCode ? { error: r.output.trim().slice(0, 200) } : {}) };
  }
  try {
    const { c, fp } = await connect(m, { probe: true });
    const trusted = m.hostKey === fp;
    let os: string | null = null;
    if (trusted) { os = (await execOn(c, "uname -srm 2>/dev/null || ver", 10_000, 300)).output.trim() || null; write({ ...m, os, lastSeen: Date.now(), lastError: null }); }
    else c.end();
    return { fingerprint: fp, trusted, os };
  } catch (e) {
    const msg = (e as Error).message;
    // A fingerprint can still be shown when only auth failed.
    write({ ...m, lastError: msg });
    return { fingerprint: "", trusted: false, os: null, error: msg };
  }
}
export function trustMachine(id: string, fp: string) {
  const m = getMachine(id); if (!m) throw new Error("no such machine");
  if (!/^SHA256:[A-Za-z0-9+/]{43}$/.test(fp)) throw new Error("not a SHA256 fingerprint");
  audit("machine.trusted", "you", { id, fingerprint: fp });
  return write({ ...m, hostKey: fp });
}

/** Run one command. Caller has already applied policy. */
export async function runRemote(id: string, cmd: string, timeoutMs = 120_000) {
  const m = getMachine(id); if (!m) throw new Error(`no machine "${id}"`);
  const t0 = Date.now();
  if (m.auth === "local") {
    const r = await execLocal(cmd, timeoutMs);
    write({ ...m, lastSeen: Date.now(), lastError: null });
    return { ...r, ms: Date.now() - t0 };
  }
  if (!m.hostKey) throw new Error(`${m.label}'s host key isn't trusted yet. Ask the user to open Remote machines and trust it.`);
  try {
    const { c } = await connect(m);
    const r = await execOn(c, cmd, timeoutMs);
    write({ ...m, lastSeen: Date.now(), lastError: null });
    return { ...r, ms: Date.now() - t0 };
  } catch (e) { write({ ...m, lastError: (e as Error).message }); throw e; }
}
export const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

// ---------- which squads may use which machines ----------
export const grantMachines = (squadId: string, ids: string[]) => { if (ids.length) setSetting(`machines.grant:${squadId}`, ids); };
export function machinesFor(squadId: string): Machine[] {
  const kind = (db.prepare("SELECT kind FROM squads WHERE id = ?").get(squadId) as any)?.kind;
  if (kind === "eval") return [];
  const granted = new Set(getSetting<string[]>(`machines.grant:${squadId}`, []));
  return listMachines().filter((m) => m.everywhere || granted.has(m.id));
}
export const machinesLine = (ms: Machine[]) => ms.map((m) => `${m.id} (${m.label}: ${m.auth === "local" ? `the user's own computer, user ${m.user}` : `${m.user}@${m.host}`}${m.os ? `, ${m.os}` : ""}; mode ${m.mode})`).join("; ");

/** Policy for a remote command: hard blocks always win, then the machine's mode. */
export function decideRemote(m: Machine, cmd: string, autonomy: Autonomy): Decision {
  const pol = checkCommand(cmd, autonomy);
  if (pol.category === "hard") return pol;
  if (m.mode === "ask") return { ...pol, action: "ask", reason: `${m.label} asks before every command` };
  if (m.mode === "safe") return pol.action === "allow" && pol.category === "shell" && pol.risk === "low"
    ? { ...pol, reason: `read-only command on ${m.label}` } : { ...pol, action: "ask", reason: `${pol.reason}; ${m.label} runs only read-only commands on its own` };
  return pol.risk === "high" ? { ...pol, action: "ask", reason: `${pol.reason}; high-risk commands on ${m.label} always ask` } : { ...pol, action: "allow", reason: `${m.label} is on auto` };
}

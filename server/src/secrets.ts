import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "./config.js";

/** API keys and MCP tokens are encrypted at rest with AES-256-GCM.
 *  MVP: the master key is VPIE_SECRET or a generated file next to the DB.
 *  Production: swap this module for a KMS / Vault client. Secrets never go into prompts. */
function masterKey(): Buffer {
  if (process.env.VPIE_SECRET) return crypto.createHash("sha256").update(process.env.VPIE_SECRET).digest();
  const file = path.join(path.dirname(config.dbPath), "secret.key");
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString("hex"), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(file, "utf8").trim(), "hex");
}
const KEY = masterKey();

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", KEY, iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

export function decrypt(blob: string): string {
  const [iv, tag, enc] = blob.split(".").map((s) => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

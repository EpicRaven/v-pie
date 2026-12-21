import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { db, json } from "./db.js";
import { safePath } from "./sandbox.js";
import { audit } from "./settings.js";
import { netFetch } from "./net.js";

/** Skills library. The catalog (every skill listed on claudemarketplaces.com) ships with the app;
 *  a skill's SKILL.md and files are fetched from its GitHub repo only when you install it, and
 *  an agent only gets the skills you attach to it. */
type Entry = { n: string; r: string; p: string; d: string; t: string[]; s: number; i: number; u: string; o?: number; l?: string | null; g?: string | null; m?: number };
type Catalog = { source: string; fetchedAt: string; count: number; categories: Record<string, string>; skills: Entry[] };

const here = path.dirname(fileURLToPath(import.meta.url));
const dataCopy = () => path.join(path.dirname(config.dbPath), "skills-catalog.json.gz");
const bundled = () => [process.env.SKILLS_CATALOG, path.join(here, "../catalog/skills.json.gz"), path.join(here, "catalog/skills.json.gz")]
  .filter(Boolean).find((f) => fs.existsSync(f!)) as string | undefined;
const skillsDir = () => path.join(path.dirname(config.dbPath), "skills");

let catalog: Catalog | null = null;
export function loadCatalog(): Catalog {
  if (catalog) return catalog;
  const f = fs.existsSync(dataCopy()) ? dataCopy() : bundled();
  catalog = f ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString()) as Catalog
    : { source: "", fetchedAt: "", count: 0, categories: {}, skills: [] };
  return catalog;
}
export const skillId = (e: { r: string; n: string }) => `${e.r}/${e.n}`;

export function searchCatalog(q = "", category = "", sort = "installs", offset = 0, limit = 30) {
  const c = loadCatalog();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  let rows = c.skills.map((e) => {
    if (category && !e.t.includes(category)) return null;
    if (!words.length) return { e, score: 0 };
    const name = e.n.toLowerCase(), repo = e.r.toLowerCase(), d = e.d.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (name === w) score += 20; else if (name.includes(w)) score += 8;
      else if (repo.includes(w)) score += 4; else if (d.includes(w)) score += 2; else return null;
    }
    return { e, score };
  }).filter((x): x is { e: Entry; score: number } => !!x);
  rows.sort((a, b) => b.score - a.score || (sort === "stars" ? b.e.s - a.e.s : sort === "updated" ? b.e.u.localeCompare(a.e.u) : b.e.i - a.e.i));
  const installed = new Set(listInstalled().map((s) => s.id));
  return { total: rows.length, catalogSize: c.count, fetchedAt: c.fetchedAt, source: c.source,
    items: rows.slice(offset, offset + limit).map(({ e }) => ({ id: skillId(e), name: e.n, repo: e.r, path: e.p, description: e.d, tags: e.t,
      stars: e.s, installs: e.i, updatedAt: e.u, installed: installed.has(skillId(e)),
      official: !!e.o, license: e.l ?? null, plugin: e.g ?? null,
      listingUrl: !e.o || e.m ? `https://claudemarketplaces.com/skills/${e.r}/${e.n}` : null, sourceUrl: `https://github.com/${e.r}/blob/HEAD/${e.p}` })) };
}
export function categories() {
  const c = loadCatalog(), counts = new Map<string, number>();
  for (const e of c.skills) for (const t of e.t) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].filter(([t]) => c.categories[t]).map(([id, n]) => ({ id, label: c.categories[id], count: n })).sort((a, b) => b.count - a.count);
}

const UA = { "user-agent": "v-pie-skills", accept: "application/vnd.github+json" };
const get = (u: string) => netFetch(u, { headers: UA, redirect: "follow" }, { timeoutMs: 20_000 });

export function parseFrontmatter(md: string) {
  const m = md.match(/^---\s*\n([\s\S]*?)\n---\s*\n?/);
  const fm: Record<string, string> = {};
  if (m) for (const line of m[1].split("\n")) { const kv = line.match(/^([\w-]+):\s*(.*)$/); if (kv) fm[kv[1]] = kv[2].replace(/^["']|["']$/g, ""); }
  return { fm, body: m ? md.slice(m[0].length) : md };
}

/** Fetch SKILL.md (and, best effort, the files beside it) from GitHub. Returns the text for review. */
export async function previewSkill(id: string) {
  const e = loadCatalog().skills.find((x) => skillId(x) === id);
  if (!e) throw new Error("not in the catalog");
  const r = await get(`https://raw.githubusercontent.com/${e.r}/HEAD/${e.p}`);
  if (!r.ok) throw new Error(`GitHub returned ${r.status} for ${e.p}`);
  const md = (await r.text()).slice(0, 200_000);
  return { entry: e, md, ...parseFrontmatter(md) };
}

export async function installSkill(id: string) {
  const { entry: e, md, fm } = await previewSkill(id);
  const dir = path.join(skillsDir(), id.replace(/[^\w.-]+/g, "__"));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "SKILL.md"), md);
  // Files beside SKILL.md (scripts, references) via the GitHub contents API: best effort, capped.
  const files = ["SKILL.md"];
  const base = path.posix.dirname(e.p);
  let bytes = md.length;
  const walk = async (rel: string, depth: number) => {
    if (depth > 2 || files.length >= 40) return;
    const r = await get(`https://api.github.com/repos/${e.r}/contents/${rel}`).catch(() => null);
    if (!r?.ok) return;
    const list = await r.json().catch(() => []) as any[];
    for (const it of Array.isArray(list) ? list : []) {
      if (files.length >= 40 || bytes > 2_000_000) return;
      const relPath = path.posix.relative(base, it.path);
      if (!relPath || relPath === "SKILL.md" || relPath.startsWith("..")) continue;
      if (it.type === "dir") await walk(it.path, depth + 1);
      else if (it.type === "file" && it.download_url && it.size < 300_000) {
        const fr = await get(it.download_url).catch(() => null);
        if (!fr?.ok) continue;
        const buf = Buffer.from(await fr.arrayBuffer());
        const dst = path.join(dir, relPath);
        if (!dst.startsWith(dir + path.sep)) continue;
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.writeFileSync(dst, buf);
        files.push(relPath); bytes += buf.length;
      }
    }
  };
  if (base && base !== ".") await walk(base, 0);
  const sha = crypto.createHash("sha256").update(md).digest("hex").slice(0, 12);
  db.prepare(`INSERT INTO skills (id, name, description, repo, path, source_url, files, stars, installs, sha, installed_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, files = excluded.files, sha = excluded.sha, installed_at = excluded.installed_at`)
    .run(id, fm.name || e.n, fm.description || e.d, e.r, e.p, `https://github.com/${e.r}/blob/HEAD/${e.p}`, JSON.stringify(files), e.s, e.i, sha, Date.now());
  audit("skill.installed", "you", { id, files: files.length, sha });
  return getInstalled(id)!;
}

const row = (r: any) => ({ id: r.id as string, name: r.name as string, description: r.description as string, repo: r.repo as string, path: r.path as string,
  sourceUrl: r.source_url as string, files: json<string[]>(r.files, []), stars: r.stars, installs: r.installs, sha: r.sha, installedAt: r.installed_at });
export const listInstalled = () => (db.prepare("SELECT * FROM skills ORDER BY installed_at DESC").all() as any[]).map(row);
export const getInstalled = (id: string) => { const r = db.prepare("SELECT * FROM skills WHERE id = ?").get(id); return r ? row(r) : undefined; };
export function uninstallSkill(id: string) {
  db.prepare("DELETE FROM skills WHERE id = ?").run(id);
  fs.rmSync(path.join(skillsDir(), id.replace(/[^\w.-]+/g, "__")), { recursive: true, force: true });
  audit("skill.removed", "you", { id });
}
export function readSkillFile(id: string, file = "SKILL.md"): string | null {
  const dir = path.join(skillsDir(), id.replace(/[^\w.-]+/g, "__"));
  const f = path.resolve(dir, file);
  if (!f.startsWith(dir + path.sep) || !fs.existsSync(f)) return null;
  return fs.readFileSync(f, "utf8");
}
/** Copy the skill's files into the squad workspace (.skills/<name>/) so Hook can run its scripts. */
export function stageInWorkspace(squadId: string, id: string): string {
  const s = getInstalled(id)!;
  const rel = `.skills/${s.name.replace(/[^\w.-]+/g, "-")}`;
  const dst = safePath(squadId, rel), src = path.join(skillsDir(), id.replace(/[^\w.-]+/g, "__"));
  if (fs.existsSync(src)) fs.cpSync(src, dst, { recursive: true });
  return rel;
}

/** Re-download the catalog from claudemarketplaces.com into the data folder. */
export async function refreshCatalog() {
  // @ts-ignore: plain ESM build script shared with `npm run skills:catalog` (bundled into server.mjs)
  const { buildCatalog } = await import("../scripts/build-skills-catalog.mjs");
  const cat = await buildCatalog();
  fs.writeFileSync(dataCopy(), zlib.gzipSync(JSON.stringify(cat), { level: 9 }));
  catalog = null;
  audit("skill.catalog", "you", { count: cat.count });
  return { count: cat.count, fetchedAt: cat.fetchedAt };
}

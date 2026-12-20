// Builds server/catalog/skills.json.gz from the public skills catalog on claudemarketplaces.com
// (https://claudemarketplaces.com/.well-known/ard.json → /ard/skills-N.json).
// The catalog holds listings only: name, description, repo, SKILL.md path, tags, stars, installs.
// Skill bodies are fetched from GitHub when a user installs one.
// Usage: node scripts/build-skills-catalog.mjs [outFile]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { collectAnthropicSkills, mergeAnthropic } from "./anthropic-skills.mjs";

const SITE = "https://claudemarketplaces.com";
const out = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../catalog/skills.json.gz");

export async function buildCatalog(fetchImpl = fetch) {
  const get = async (u) => { const r = await fetchImpl(u, { signal: AbortSignal.timeout(60_000) }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r; };
  const index = await (await get(`${SITE}/.well-known/ard.json`)).json();
  const parts = index.entries.filter((e) => /catalog\/skills-\d+$/.test(e.identifier)).map((e) => e.url);
  if (!parts.length) throw new Error("no skills catalog parts listed in ard.json");
  // Category labels, from the site's llms.txt ("- [Label](https://claudemarketplaces.com/skills/category/slug): …").
  const llms = await (await get(`${SITE}/llms.txt`)).text().catch(() => "");
  const categories = {};
  for (const m of llms.matchAll(/\[([^\]]+)\]\(https:\/\/claudemarketplaces\.com\/skills\/category\/([\w-]+)\)/g)) categories[m[2]] = m[1];
  const skills = [], seen = new Set();
  for (const u of parts) {
    for (const e of (await (await get(u)).json()).entries ?? []) {
      const m = String(e.url).match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/[^/]+\/(.+)$/);
      if (!m || seen.has(e.identifier)) continue;
      seen.add(e.identifier);
      skills.push({
        n: e.displayName, r: `${m[1]}/${m[2]}`, p: m[3],
        d: String(e.description ?? "").replace(/\s+/g, " ").slice(0, 300),
        t: (e.tags ?? []).filter((t) => t !== "claude-code-skill"),
        s: e.metadata?.stars ?? 0, i: e.metadata?.installs ?? 0, u: String(e.updatedAt ?? "").slice(0, 10),
      });
    }
  }
  skills.sort((a, b) => b.i - a.i || b.s - a.s);
  const catalog = { source: SITE, fetchedAt: new Date().toISOString(), count: skills.length, categories, skills };
  // Anthropic's own marketplaces (code.claude.com/docs/en/plugins/anthropic-marketplaces). Best effort: the
  // marketplace catalog still works if GitHub is unreachable.
  try { return mergeAnthropic(catalog, await collectAnthropicSkills({ localDir: process.env.ANTHROPIC_SKILLS_DIR, fetchImpl })); }
  catch (e) { console.warn(`Anthropic marketplaces skipped: ${e.message}`); return catalog; }
}

if (process.argv[1]?.endsWith("build-skills-catalog.mjs")) {
  // --official-only: keep the current marketplace listings and only (re)merge Anthropic's marketplaces.
  const cat = process.argv.includes("--official-only")
    ? mergeAnthropic(JSON.parse(zlib.gunzipSync(fs.readFileSync(out)).toString()), await collectAnthropicSkills({ localDir: process.env.ANTHROPIC_SKILLS_DIR }))
    : await buildCatalog();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, zlib.gzipSync(JSON.stringify(cat), { level: 9 }));
  console.log(`✓ ${cat.count} skills, ${Object.keys(cat.categories).length} categories → ${out} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB)`);
}

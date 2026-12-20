// Collects the skills in Anthropic's own plugin marketplaces, as listed on
// https://code.claude.com/docs/en/plugins/anthropic-marketplaces:
//   anthropics/skills, anthropics/knowledge-work-plugins, anthropics/claude-plugins-official
// Only skills that live in those repos are listed. Partner plugins in the official marketplace
// live in their authors' repos, and are not included here.
// Listings only (name, description, path, license): bodies are fetched from GitHub on install.
import fs from "node:fs";
import path from "node:path";

export const ANTHROPIC_REPOS = [
  { repo: "anthropics/skills", label: "Anthropic Agent Skills" },
  { repo: "anthropics/knowledge-work-plugins", label: "Knowledge work plugins" },
  { repo: "anthropics/claude-plugins-official", label: "Claude plugins (official)" },
];

function frontmatter(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const fm = {};
  if (!m) return fm;
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (kv) { key = kv[1]; fm[key] = kv[2].replace(/^["'>|-]+\s*|["']$/g, "").trim(); }
    else if (key && /^\s+\S/.test(line)) fm[key] = `${fm[key]} ${line.trim()}`.trim();
  }
  return fm;
}
const licenseOf = (text) => !text ? null : /Apache License/i.test(text) ? "Apache-2.0" : /MIT License/i.test(text) ? "MIT" : "See LICENSE (not open source)";

/** @param {{ localDir?: string, fetchImpl?: typeof fetch }} opts  localDir holds clones named after each repo (e.g. <dir>/skills). */
export async function collectAnthropicSkills({ localDir, fetchImpl = fetch } = {}) {
  const UA = { "user-agent": "v-pie-skills", accept: "application/vnd.github+json" };
  const get = async (u, json) => {
    const r = await fetchImpl(u, { headers: UA, signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
    return json ? r.json() : r.text();
  };
  const out = [];
  for (const { repo } of ANTHROPIC_REPOS) {
    const short = repo.split("/")[1];
    const dir = localDir && path.join(localDir, short);
    const local = dir && fs.existsSync(path.join(dir, ".git"));
    let files;
    if (local) {
      files = [];
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name === ".git" || e.name === "node_modules") continue;
        const f = path.join(d, e.name);
        if (e.isDirectory()) walk(f); else files.push(path.relative(dir, f).split(path.sep).join("/"));
      } };
      walk(dir);
    } else {
      const tree = await get(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`, true);
      files = tree.tree.filter((t) => t.type === "blob").map((t) => t.path);
    }
    const read = async (p) => local ? fs.readFileSync(path.join(dir, p), "utf8") : get(`https://raw.githubusercontent.com/${repo}/HEAD/${p}`);
    const has = new Set(files);
    const repoLicense = has.has("LICENSE") ? licenseOf(await read("LICENSE").catch(() => "")) : null;
    for (const p of files.filter((f) => /(^|\/)SKILL\.md$/.test(f) && !/(^|\/)(template|example-plugin)\//.test(f))) {
      const fm = frontmatter(await read(p).catch(() => ""));
      const folder = p.split("/").slice(0, -1);
      const name = fm.name || folder.at(-1);
      if (!name) continue;
      // Plugin repos: skills sit at <plugin>/skills/<skill>/SKILL.md (or plugins/<plugin>/skills/…).
      const si = folder.lastIndexOf("skills");
      const plugin = repo === "anthropics/skills" ? null : (si > 0 ? folder[si - 1] : folder[0]);
      const own = folder.map((_, i) => [...folder.slice(0, folder.length - i), "LICENSE.txt"].join("/")).find((f) => has.has(f))
        ?? folder.map((_, i) => [...folder.slice(0, folder.length - i), "LICENSE"].join("/")).find((f) => has.has(f));
      const license = own ? licenseOf(await read(own).catch(() => "")) : repoLicense;
      out.push({ n: plugin ? `${plugin}:${name}` : name, r: repo, p, d: String(fm.description ?? "").replace(/\s+/g, " ").slice(0, 300),
        t: ["anthropic"], s: 0, i: 0, u: "", o: 1, l: license, g: plugin });
    }
  }
  return out;
}

/** Merge official listings into a marketplace catalog: matching entries (same repo + path) are marked official, the rest are added. */
export function mergeAnthropic(catalog, official) {
  const skills = catalog.skills.filter((e) => !(e.o && !e.m)).map((e) => {
    const { o, l, g, m, ...rest } = e; return { ...rest, t: (rest.t ?? []).filter((t) => t !== "anthropic") };
  });
  const byPath = new Map(skills.map((e) => [`${e.r}/${e.p}`, e]));
  for (const a of official) {
    const hit = byPath.get(`${a.r}/${a.p}`);
    if (hit) Object.assign(hit, { t: [...hit.t, "anthropic"], o: 1, l: a.l, g: a.g, m: 1, d: hit.d || a.d, n: a.g ? a.n : hit.n });
    else skills.push(a);
  }
  skills.sort((a, b) => b.i - a.i || b.s - a.s);
  // One listing per id (repo/name), keeping the most-installed: the marketplace lists a few skills twice.
  const seen = new Set();
  const unique = skills.filter((e) => { const id = `${e.r}/${e.n}`; if (seen.has(id)) return false; seen.add(id); return true; });
  skills.length = 0; skills.push(...unique);
  return { ...catalog, count: skills.length, categories: { anthropic: "Anthropic official", ...catalog.categories }, skills,
    official: { repos: ANTHROPIC_REPOS, count: official.length, fetchedAt: new Date().toISOString() } };
}

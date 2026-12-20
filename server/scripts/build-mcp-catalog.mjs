// Builds server/catalog/mcp.json.gz: one catalog of MCP servers (connectors) merged from
//   R  the official MCP Registry   registry.modelcontextprotocol.io (GitHub's registry, github.com/mcp, draws from it)
//   C  Claude Marketplaces          claudemarketplaces.com/.well-known/ard.json → /ard/mcp-N.json (stars, categories)
//   D  Docker MCP Catalog           hub.docker.com/u/mcp (images run locally with Docker)
//   M  mcpservers.org               its list on GitHub (github.com/wong2/awesome-mcp-servers)
// Optional, when the hosts are reachable: S Smithery, G Glama, P PulseMCP (see EXTRA below).
// Listings only (name, description, remote URL or package, secrets it needs). Nothing is installed or run.
// Usage: node scripts/build-mcp-catalog.mjs [outFile]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const REGISTRY = "https://registry.modelcontextprotocol.io/v0/servers";
const CM = "https://claudemarketplaces.com";
const DOCKER = "https://hub.docker.com/v2/repositories/mcp/";
const MCPSERVERS_README = "https://raw.githubusercontent.com/wong2/awesome-mcp-servers/main/README.md";
// A namespace publishing more than this many servers with no stars or listing elsewhere is a bulk generator.
const BULK = 150;

const clip = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const ghRepo = (u) => { const m = String(u ?? "").match(/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?]|$)/i); return m ? `${m[1]}/${m[2]}`.toLowerCase() : null; };
const slugLabel = (s) => s.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bAnd\b/g, "&").replace(/\bUi Ux\b/i, "UI/UX").replace(/\bAi\b/g, "AI").replace(/\bApi(s?)\b/g, "API$1");

export async function buildMcpCatalog({ fetchImpl = fetch, log = console.log } = {}) {
  const get = async (u, tries = 3) => {
    for (let i = 0; ; i++) {
      try { const r = await fetchImpl(u, { signal: AbortSignal.timeout(60_000), headers: { "user-agent": "v-pie-catalog" } }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r; }
      catch (e) { if (i + 1 >= tries) throw e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
    }
  };
  const byId = new Map(); // id → entry
  const sources = {};

  // ---- R: official registry (latest version of every server) ----
  let cursor = null, pages = 0;
  do {
    const d = await (await get(`${REGISTRY}?limit=100&version=latest${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`)).json();
    for (const { server: s, _meta } of d.servers ?? []) {
      const meta = _meta?.["io.modelcontextprotocol.registry/official"] ?? {};
      if (meta.status && meta.status !== "active") continue;
      byId.set(s.name, {
        id: s.name, n: clip(s.title || s.name.split("/").pop(), 80), d: clip(s.description, 220), v: s.version ?? "",
        w: s.websiteUrl ?? "", r: ghRepo(s.repository?.url) ?? "",
        rm: (s.remotes ?? []).filter((x) => /^https:\/\//.test(x.url ?? "") && !/\{/.test(x.url)).map((x) => [x.type === "sse" ? "sse" : "http", x.url, (x.headers ?? []).filter((h) => h.isSecret || h.isRequired).map((h) => h.name)]),
        pk: (s.packages ?? []).map((p) => [p.registryType ?? p.registry_type ?? "", p.identifier ?? p.name ?? "", p.transport?.type ?? "stdio",
          (p.environmentVariables ?? p.environment_variables ?? []).filter((e) => e.isSecret || e.isRequired).map((e) => e.name)]),
        s: 0, p: 0, t: [], src: ["R"], u: String(meta.updatedAt ?? meta.publishedAt ?? "").slice(0, 10), l: "",
      });
    }
    cursor = d.metadata?.nextCursor; pages++;
    if (pages % 100 === 0) log(`  registry: ${byId.size} servers…`);
  } while (cursor);
  sources.registry = byId.size;
  log(`registry: ${byId.size} servers`);

  // ---- C: Claude Marketplaces (adds stars, categories, listing links; most entries map to registry names) ----
  const categories = {};
  try {
    const llms = await (await get(`${CM}/llms.txt`)).text().catch(() => "");
    for (const m of llms.matchAll(/\[([^\]]+)\]\(https:\/\/claudemarketplaces\.com\/mcp\/category\/([\w-]+)\)/g)) categories[m[2]] = m[1];
    const index = await (await get(`${CM}/.well-known/ard.json`)).json();
    let n = 0;
    for (const u of index.entries.filter((e) => /catalog\/mcp-\d+$/.test(e.identifier)).map((e) => e.url)) {
      for (const e of (await (await get(u)).json()).entries ?? []) {
        const md = e.metadata ?? {}, tags = (e.tags ?? []).filter((t) => t !== "mcp-server");
        for (const t of tags) categories[t] ??= slugLabel(t);
        const id = md.mcpRegistryName && byId.has(md.mcpRegistryName) ? md.mcpRegistryName : null;
        const remote = String(md.installCommand ?? "").match(/https:\/\/\S+/)?.[0]?.replace(/['"]$/, "");
        if (id) {
          const x = byId.get(id);
          x.s = Math.max(x.s, md.stars ?? 0); x.t = [...new Set([...x.t, ...tags])]; x.l = md.listingUrl ?? x.l; x.r ||= ghRepo(md.repository) ?? ""; x.src.push("C");
        } else {
          const key = `cm:${md.listingUrl?.split("/mcp/")[1] ?? e.identifier}`;
          if (byId.has(key)) continue;
          byId.set(key, { id: key, n: clip(e.displayName, 80), d: clip(e.description, 220), v: e.version ?? "", w: "", r: ghRepo(md.repository) ?? "",
            rm: remote ? [["http", remote, []]] : [], pk: [], s: md.stars ?? 0, p: 0, t: tags, src: ["C"], u: String(e.updatedAt ?? "").slice(0, 10), l: md.listingUrl ?? "" });
        }
        n++;
      }
    }
    sources.claudemarketplaces = n;
    log(`claudemarketplaces: ${n} listings`);
  } catch (e) { log(`claudemarketplaces skipped: ${e.message}`); }

  // ---- D: Docker MCP Catalog (container images; run locally) ----
  try {
    // Anonymous clients may only read the first page, so read that first page in several sort orders.
    let n = 0;
    for (const ord of ["", "-pull_count", "pull_count", "name", "-name", "last_updated", "-last_updated"]) {
      const d = await (await get(`${DOCKER}?page_size=100${ord ? `&ordering=${ord}` : ""}`)).json().catch(() => ({}));
      for (const r of d.results ?? []) {
        if (byId.has(`docker:mcp/${r.name}`)) continue;
        const tags = (r.categories ?? []).map((c) => { categories[`docker-${c.slug}`] ??= c.name; return `docker-${c.slug}`; });
        byId.set(`docker:mcp/${r.name}`, { id: `docker:mcp/${r.name}`, n: slugLabel(r.name), d: clip(r.description, 220), v: "", w: `https://hub.docker.com/r/mcp/${r.name}`, r: "",
          rm: [], pk: [["oci", `docker.io/mcp/${r.name}`, "stdio", []]], s: r.star_count ?? 0, p: r.pull_count ?? 0, t: tags, src: ["D"], u: String(r.last_updated ?? "").slice(0, 10), l: "" });
        n++;
      }
    }
    sources.docker = n;
    log(`docker: ${n} images`);
  } catch (e) { log(`docker skipped: ${e.message}`); }

  // ---- M: mcpservers.org list ----
  try {
    const md = await (await get(MCPSERVERS_README)).text();
    const byRepo = new Map(); for (const x of byId.values()) if (x.r) byRepo.set(x.r, x);
    let section = "", n = 0;
    for (const line of md.split("\n")) {
      const h = line.match(/^##+\s+(.+)/); if (h) { section = h[1].replace(/[^\w &/-]/g, "").trim(); continue; }
      const m = line.match(/^\s*[-*]\s+\*\*\[([^\]]+)\]\(([^)]+)\)\*\*\s*[-–—:]?\s*(.*)$/); if (!m || !section || /sponsor/i.test(section)) continue;
      const tag = `list-${section.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
      categories[tag] ??= section;
      const repo = ghRepo(m[2]);
      const remote = m[3].match(/https:\/\/[^\s)\]]+\/(?:mcp|sse)\/?(?=[\s)\]]|$)/)?.[0];
      const hit = repo && byRepo.get(repo);
      if (hit) { if (!hit.src.includes("M")) hit.src.push("M"); if (!hit.t.includes(tag)) hit.t.push(tag); n++; continue; }
      const id = `list:${repo ?? m[1].toLowerCase().replace(/\W+/g, "-")}`;
      if (byId.has(id)) continue;
      byId.set(id, { id, n: clip(m[1], 80), d: clip(m[3].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"), 220), v: "", w: repo ? "" : m[2], r: repo ?? "",
        rm: remote ? [["http", remote, []]] : [], pk: [], s: 0, p: 0, t: [tag], src: ["M"], u: "", l: "https://mcpservers.org/" });
      n++;
    }
    sources.mcpservers = n;
    log(`mcpservers.org: ${n} listings`);
  } catch (e) { log(`mcpservers.org skipped: ${e.message}`); }

  // ---- quality: drop bulk-generated registry entries with no signal from anywhere else ----
  const perNs = new Map();
  for (const x of byId.values()) if (x.src[0] === "R") { const ns = x.id.split("/")[0]; perNs.set(ns, (perNs.get(ns) ?? 0) + 1); }
  let dropped = 0; const bulkNs = new Set([...perNs].filter(([, c]) => c > BULK).map(([ns]) => ns));
  for (const [id, x] of byId) if (x.src.length === 1 && x.src[0] === "R" && bulkNs.has(id.split("/")[0]) && !x.s) { byId.delete(id); dropped++; }
  log(`dropped ${dropped} bulk-generated entries from ${bulkNs.size} publishers`);

  const servers = [...byId.values()].map((x) => ({ ...x, src: [...new Set(x.src)] }));
  const score = (x) => Math.log10(x.s + 1) * 3 + Math.log10(x.p + 1) * 2 + x.src.length * 1.5 + (x.rm.length ? 0.5 : 0);
  servers.sort((a, b) => score(b) - score(a) || a.n.localeCompare(b.n));
  return { fetchedAt: new Date().toISOString(), count: servers.length, sources, skipped: { bulk: dropped, publishers: bulkNs.size }, categories, servers };
}

if (process.argv[1]?.endsWith("build-mcp-catalog.mjs")) {
  const out = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../catalog/mcp.json.gz");
  const cat = await buildMcpCatalog();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, zlib.gzipSync(JSON.stringify(cat), { level: 9 }));
  console.log(`✓ ${cat.count} MCP servers → ${out} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB)`, cat.sources);
}

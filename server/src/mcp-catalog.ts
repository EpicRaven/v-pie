import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { config } from "./config.js";
import { listConnections } from "./connections.js";

/** Connector catalog: MCP servers from the official MCP Registry, Claude Marketplaces, Docker's MCP
 *  Catalog and mcpservers.org, merged and de-duplicated (scripts/build-mcp-catalog.mjs). Listings only:
 *  nothing runs until you connect one, and only remote (https) servers can be used by agents directly. */
type Remote = [type: string, url: string, secrets: string[]];
type Pkg = [registry: string, id: string, transport: string, secrets: string[]];
export type McpEntry = { id: string; n: string; d: string; v: string; w: string; r: string; rm: Remote[]; pk: Pkg[]; s: number; p: number; t: string[]; src: string[]; u: string; l: string };
type Catalog = { fetchedAt: string; count: number; sources: Record<string, number>; skipped?: { bulk: number; publishers: number }; categories: Record<string, string>; servers: McpEntry[] };

const here = path.dirname(fileURLToPath(import.meta.url));
const dataCopy = () => path.join(path.dirname(config.dbPath), "mcp-catalog.json.gz");
const bundled = () => [process.env.MCP_CATALOG, path.join(here, "../catalog/mcp.json.gz"), path.join(here, "catalog/mcp.json.gz")]
  .filter(Boolean).find((f) => fs.existsSync(f!)) as string | undefined;

let cat: Catalog | null = null;
export function loadMcpCatalog(): Catalog {
  if (cat) return cat;
  const f = fs.existsSync(dataCopy()) ? dataCopy() : bundled();
  cat = f ? JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString()) as Catalog
    : { fetchedAt: "", count: 0, sources: {}, categories: {}, servers: [] };
  return cat;
}

export const SOURCES: Record<string, { label: string; url: string }> = {
  R: { label: "MCP Registry", url: "https://registry.modelcontextprotocol.io/" },
  C: { label: "Claude Marketplaces", url: "https://claudemarketplaces.com/mcp" },
  D: { label: "Docker MCP Catalog", url: "https://hub.docker.com/mcp" },
  M: { label: "mcpservers.org", url: "https://mcpservers.org/" },
  G: { label: "GitHub MCP Registry", url: "https://github.com/mcp" },
  S: { label: "mcp.so", url: "https://mcp.so/" },
};

/** A short connection name from a server id: "io.github.stripe/agent-toolkit" → "stripe". */
export function connName(e: Pick<McpEntry, "id" | "n">) {
  const base = e.n.toLowerCase().replace(/\bmcp\b|\bserver\b/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return (base || e.id.split(/[/:]/).pop()!.toLowerCase().replace(/[^a-z0-9]+/g, "-")).slice(0, 40);
}

const shape = (e: McpEntry, connected: Set<string>) => ({
  id: e.id, name: e.n, description: e.d, version: e.v, website: e.w || (e.r ? `https://github.com/${e.r}` : ""), repo: e.r,
  remote: e.rm[0] ? { type: e.rm[0][0], url: e.rm[0][1], secrets: e.rm[0][2] } : null,
  packages: e.pk.map(([registry, id, transport, secrets]) => ({ registry, id, transport, secrets })),
  stars: e.s, pulls: e.p, tags: e.t, sources: e.src, updatedAt: e.u, listingUrl: e.l || null,
  connName: connName(e), connected: connected.has(connName(e)),
});

export function searchMcp(q = "", category = "", sort = "popular", kind = "", source = "", offset = 0, limit = 30) {
  const c = loadMcpCatalog();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows: { e: McpEntry; score: number }[] = [];
  const cats = category ? category.split(",") : [];
  for (const e of c.servers) {
    if (cats.length && !cats.some((x) => e.t.includes(x))) continue;
    if (kind === "remote" && !e.rm.length) continue;
    if (kind === "local" && e.rm.length) continue;
    if (source && !e.src.includes(source)) continue;
    if (!words.length) { rows.push({ e, score: 0 }); continue; }
    // Ignore the reverse-DNS prefix ("io.github.someone/…") so "github" doesn't match every GitHub-hosted server.
    const name = e.n.toLowerCase(), id = e.id.toLowerCase().replace(/^(io\.github\.|com\.github\.|cm:|list:|docker:)/, ""), d = e.d.toLowerCase();
    let score = 0, miss = false;
    for (const w of words) {
      if (name === w) score += 30; else if (name.startsWith(w)) score += 14; else if (name.includes(w)) score += 9;
      else if (id.includes(w) || e.r.split("/")[1]?.includes(w)) score += 5; else if (d.includes(w)) score += 2; else { miss = true; break; }
    }
    if (!miss) rows.push({ e, score: score + Math.log10(e.s + 1) * 2 + Math.log10(e.p + 1) + e.src.length * 2 });
  }
  if (words.length) rows.sort((a, b) => b.score - a.score);
  else if (sort === "stars") rows.sort((a, b) => b.e.s - a.e.s);
  else if (sort === "updated") rows.sort((a, b) => b.e.u.localeCompare(a.e.u));
  else if (sort === "name") rows.sort((a, b) => a.e.n.localeCompare(b.e.n));
  // "popular" keeps the catalog's own order (stars, pulls, listed by several directories).
  const connected = new Set(listConnections().filter((x) => x.status === "connected").map((x) => x.name));
  return { total: rows.length, catalogSize: c.count, fetchedAt: c.fetchedAt, sources: c.sources, skipped: c.skipped ?? null,
    items: rows.slice(offset, offset + limit).map(({ e }) => shape(e, connected)) };
}

export function mcpCategories() {
  const c = loadMcpCatalog(), counts = new Map<string, number>();
  for (const e of c.servers) for (const t of e.t) counts.set(t, (counts.get(t) ?? 0) + 1);
  // Merge categories that share a label across directories.
  const byLabel = new Map<string, { ids: string[]; count: number }>();
  for (const [id, n] of counts) {
    const label = c.categories[id]; if (!label) continue;
    const k = label.toLowerCase(); const cur = byLabel.get(k) ?? { ids: [], count: 0 };
    cur.ids.push(id); cur.count += n; byLabel.set(k, cur);
  }
  return [...byLabel.values()].map((v) => ({ id: v.ids.join(","), label: c.categories[v.ids[0]], count: v.count }))
    .filter((x) => x.count >= 5).sort((a, b) => b.count - a.count);
}

export function getMcp(id: string) {
  const e = loadMcpCatalog().servers.find((x) => x.id === id);
  return e ? shape(e, new Set(listConnections().filter((x) => x.status === "connected").map((x) => x.name))) : null;
}

/** Best remote server for a service an agent asked for ("stripe", "github"): exact names first, then popularity. */
export function bestRemoteFor(service: string) {
  const r = searchMcp(service, "", "popular", "remote", "", 0, 5).items;
  const s = service.toLowerCase();
  return r.find((x) => x.name.toLowerCase() === s || x.connName === s || x.id.toLowerCase().includes(`/${s}`) || x.id.toLowerCase().startsWith(`com.${s}`)) ?? r[0] ?? null;
}

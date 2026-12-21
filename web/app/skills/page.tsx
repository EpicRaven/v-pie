"use client";
import { useEffect, useState } from "react";
import { Avatar, Empty, Modal, num, Top, useNames } from "@/components/ui";
import { api, del, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Item = { id: string; name: string; repo: string; path: string; description: string; tags: string[]; stars: number; installs: number; updatedAt: string; installed: boolean; listingUrl: string | null; sourceUrl: string; official: boolean; license: string | null; plugin: string | null };
type Page = { total: number; catalogSize: number; fetchedAt: string; source: string; items: Item[] };
type Installed = { id: string; name: string; description: string; repo: string; sourceUrl: string; files: string[]; stars: number; installs: number; sha: string; installedAt: number; agents: string[] };
type Cat = { id: string; label: string; count: number };

const SORTS: [string, string][] = [["installs", "Most installed"], ["stars", "Most stars"], ["updated", "Recently updated"]];
const TINTS = ["#EEF2FF:#4F46E5", "#ECFDF5:#047857", "#FFF7ED:#C2410C", "#F0F9FF:#0369A1", "#FDF2F8:#BE185D", "#F5F3FF:#6D28D9", "#F7FEE7:#4D7C0F", "#F4F4F5:#3F3F46"];
const tint = (k: string) => { let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0; const [bg, fg] = TINTS[h % TINTS.length].split(":"); return { background: bg, color: fg }; };
const owner = (repo: string) => repo.split("/")[0];

export default function SkillsPage() {
  const [tab, setTab] = useState<"catalog" | "installed">("catalog");
  const [q, setQ] = useState(""); const [dq, setDq] = useState("");
  const [cat, setCat] = useState(""); const [sort, setSort] = useState("installs");
  const [page, setPage] = useState<Page | null>(null); const [offset, setOffset] = useState(0);
  const [featured, setFeatured] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false); const [moreCats, setMoreCats] = useState(false);
  const { data: cats } = useApi<Cat[]>("/api/skills/categories");
  const { data: installed, reload } = useApi<Installed[]>("/api/skills", (e) => e.type.startsWith("skill.") || e.type.startsWith("agent."));
  const [open, setOpen] = useState<{ id: string; installed: boolean; forAgent?: string } | null>(null);
  const { toast } = useStore();
  // Deep link from Scout's suggestions: /skills/?open=<skill id>&for=<agent>
  useEffect(() => {
    const u = new URLSearchParams(window.location.search), id = u.get("open");
    if (id) setOpen({ id, installed: false, forAgent: u.get("for") ?? undefined });
  }, []);

  useEffect(() => { const t = setTimeout(() => setDq(q), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setOffset(0); }, [dq, cat, sort]);
  useEffect(() => {
    setLoading(true);
    api<Page>(`/api/skills/catalog?q=${encodeURIComponent(dq)}&category=${cat}&sort=${sort}&offset=${offset}`)
      .then((p) => setPage((cur) => offset && cur ? { ...p, items: [...cur.items, ...p.items] } : p)).finally(() => setLoading(false));
  }, [dq, cat, sort, offset, installed]);
  useEffect(() => { api<Page>(`/api/skills/catalog?category=anthropic&sort=installs`).then((p) => setFeatured(p.items.slice(0, 4))).catch(() => {}); }, [installed]);

  const refresh = async () => { try { const r = await post<{ count: number }>("/api/skills/catalog/refresh"); toast(`Catalog refreshed · ${num(r.count)} skills`); setOffset(0); setDq(dq + ""); } catch (e) { toast((e as Error).message); } };
  const pickCat = (id: string) => { setCat(id); setTab("catalog"); setMoreCats(false); };
  const sorted = [...(cats ?? [])].sort((a, b) => (b.id === "anthropic" ? 1 : 0) - (a.id === "anthropic" ? 1 : 0) || b.count - a.count);
  const shown = sorted.slice(0, 9), rest = sorted.slice(9);
  const restOn = rest.find((c) => c.id === cat);
  const browsing = tab === "catalog" && !dq && !cat;

  return <>
    <Top title="Skills" sub={page ? `${num(page.catalogSize)} in the catalog · ${installed?.length ?? 0} installed` : "Loading catalog…"}>
      <div className="seg">
        <button className={tab === "catalog" ? "on" : ""} onClick={() => setTab("catalog")}>Discover</button>
        <button className={tab === "installed" ? "on" : ""} onClick={() => setTab("installed")}>Installed · {installed?.length ?? 0}</button>
      </div>
      <button className="btn" onClick={refresh} title="Download the latest catalog from claudemarketplaces.com">Refresh catalog</button>
    </Top>
    <div className="page skx">
      {tab === "installed" ? <InstalledList items={installed ?? []} onOpen={(id) => setOpen({ id, installed: true })} reload={reload} /> : <>
        <div className="skx-hero">
          <div className="skx-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input autoFocus placeholder={`Search ${page ? num(page.catalogSize) : ""} skills by name, repo or what they do`} value={q} onChange={(e) => setQ(e.target.value)} />
            {q && <button className="skx-x" onClick={() => setQ("")} aria-label="Clear search">×</button>}
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
          <div className="skx-cats">
            <button className={!cat ? "on" : ""} onClick={() => pickCat("")}>All</button>
            {shown.map((c) => <button key={c.id} className={cat === c.id ? "on" : ""} onClick={() => pickCat(c.id)}>
              {c.id === "anthropic" && <span className="skx-a">A</span>}{c.id === "anthropic" ? "Anthropic official" : c.label}<small>{num(c.count)}</small></button>)}
            {rest.length > 0 && <span style={{ position: "relative" }}>
              <button className={restOn ? "on" : ""} onClick={() => setMoreCats((v) => !v)}>{restOn ? restOn.label : `${rest.length} more`} ▾</button>
              {moreCats && <div className="menu" style={{ left: "auto", right: 0, width: 240 }}>{rest.map((c) =>
                <button key={c.id} onClick={() => pickCat(c.id)} style={{ display: "flex", width: "100%" }}>{c.label}<span className="muted" style={{ marginLeft: "auto" }}>{num(c.count)}</span></button>)}</div>}
            </span>}
          </div>
          <div className="skx-note">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
            Skills are third-party instructions. You read each SKILL.md before it installs, and an agent only sees the skills you attach to it.
          </div>
        </div>

        {browsing && featured.length > 0 && <section style={{ marginBottom: 26 }}>
          <div className="skx-h"><b>From Anthropic</b><span className="muted">Official skills from Anthropic's marketplaces</span>
            <button className="link" style={{ marginLeft: "auto" }} onClick={() => pickCat("anthropic")}>See all →</button></div>
          <div className="skx-feat">{featured.map((s) => <button key={s.id} className="skx-fc" onClick={() => setOpen({ id: s.id, installed: s.installed })}>
            <span className="skx-ic" style={tint(s.plugin ?? s.name)}>{(s.plugin ?? s.name).replace(/^.*:/, "")[0]?.toUpperCase()}</span>
            <b>{s.name.replace(/^.*:/, "")}</b>
            <span className="muted" style={{ fontSize: "calc(11.5px * var(--fs, 1))" }}>{s.plugin ? `${s.plugin} plugin` : s.repo}</span>
            <span className="d">{s.description}</span>
            {s.installed ? <span className="chip c-green" style={{ alignSelf: "flex-start" }}>Installed</span> : <span className="skx-go">Preview →</span>}
          </button>)}</div>
        </section>}

        <div className="skx-h">
          <b>{cat ? (cat === "anthropic" ? "Anthropic official" : cats?.find((c) => c.id === cat)?.label) : dq ? `Results for “${dq}”` : "All skills"}</b>
          <span className="muted">{page ? `${num(page.total)} skills · ${SORTS.find(([k]) => k === sort)?.[1].toLowerCase()}` : ""}</span>
        </div>
        <div className="skx-list">{page?.items.map((s) => <SkillRow key={s.id} s={s} cats={cats ?? []} onOpen={() => setOpen({ id: s.id, installed: s.installed })} />)}</div>
        {page && !page.items.length && <Empty title="No skills match">Try fewer words or another category.</Empty>}
        {page && page.items.length < page.total && <div style={{ textAlign: "center", marginTop: 16 }}>
          <button className="btn" disabled={loading} onClick={() => setOffset(page.items.length)}>{loading ? "Loading…" : `Show more · ${num(page.total - page.items.length)} left`}</button></div>}
        {page && <div className="hint" style={{ marginTop: 22, textAlign: "center" }}>Catalog from <a className="tag" href="https://claudemarketplaces.com/" target="_blank" rel="noreferrer">claudemarketplaces.com</a> and Anthropic's marketplaces · fetched {page.fetchedAt ? new Date(page.fetchedAt).toLocaleDateString() : "—"} · skills belong to their authors; check each repo's license.</div>}
      </>}
    </div>
    {open && <SkillModal id={open.id} forAgent={open.forAgent} installed={(installed ?? []).find((s) => s.id === open.id)} onClose={() => setOpen(null)} onChanged={() => { reload(); }} />}
  </>;
}

function SkillRow({ s, cats, onOpen }: { s: Item; cats: Cat[]; onOpen: () => void }) {
  const label = cats.find((c) => c.id !== "anthropic" && s.tags.includes(c.id))?.label ?? (s.plugin ? `${s.plugin} plugin` : undefined);
  const nm = s.name.replace(/^.*:/, "");
  return <div className="skx-row" onClick={onOpen} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && onOpen()}>
    <span className="skx-ic" style={tint(owner(s.repo))}>{nm[0]?.toUpperCase()}</span>
    <div style={{ minWidth: 0 }}>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <b className="skx-n">{nm}</b>
        {s.official && <span className="chip c-acc" title="From one of Anthropic's own marketplaces">Anthropic</span>}
        <span className="muted mono skx-r">{s.repo}</span>
      </div>
      <div className="skx-d">{s.description}</div>
    </div>
    <div className="skx-meta">
      {label && <span className="chip">{label}</span>}
      {s.official && !s.installs ? <span>{s.license ?? "license in repo"}</span> : <><span title="Installs">↓ {num(s.installs)}</span><span title="GitHub stars">★ {num(s.stars)}</span></>}
    </div>
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      {s.installed ? <span className="chip c-green">Installed</span> : <button className="btn sm" onClick={(e) => { e.stopPropagation(); onOpen(); }}>Install</button>}
    </div>
  </div>;
}

function InstalledList({ items, onOpen, reload }: { items: Installed[]; onOpen: (id: string) => void; reload: () => void }) {
  if (!items.length) return <Empty title="No skills installed">Pick one from the catalog, read it, and install it for the agents that need it.</Empty>;
  return <div className="card"><table className="tbl"><thead><tr><th>Skill</th><th>Source</th><th>Files</th><th>Attached to</th><th>Installed</th><th /></tr></thead><tbody>
    {items.map((s) => <tr key={s.id} className="click" onClick={() => onOpen(s.id)}>
      <td><b>{s.name}</b><div className="hint" style={{ maxWidth: 380, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.description}</div></td>
      <td className="mono" style={{ fontSize: "calc(11.5px * var(--fs, 1))" }}>{s.repo}<div className="muted">@{s.sha?.slice(0, 7)}</div></td>
      <td>{s.files.length}</td>
      <td>{s.agents.length ? <div className="stack">{s.agents.map((a) => <Avatar key={a} id={a} size="xs" />)}</div> : <span className="muted">No agents</span>}</td>
      <td className="muted">{new Date(s.installedAt).toLocaleDateString()}</td>
      <td><button className="btn sm danger" onClick={async (e) => { e.stopPropagation(); if (confirm(`Uninstall ${s.name}?`)) { await del(`/api/skills?id=${encodeURIComponent(s.id)}`); reload(); } }}>Uninstall</button></td>
    </tr>)}</tbody></table></div>;
}

function SkillModal({ id, installed, forAgent, onClose, onChanged }: { id: string; installed?: Installed; forAgent?: string; onClose: () => void; onChanged: () => void }) {
  const { agents, reloadAgents, toast } = useStore();
  const name = useNames();
  const [p, setP] = useState<{ md: string; name: string; description: string; repo: string; path: string } | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const llm = agents.filter((a) => a.kind === "llm");
  const [pick, setPick] = useState<string[]>([...new Set([...(installed?.agents ?? []), ...(forAgent ? [forAgent] : [])])]);
  useEffect(() => { api(`/api/skills/preview?id=${encodeURIComponent(id)}`).then(setP).catch((e) => setErr(e.message)); }, [id]);
  const flip = (a: string) => setPick((x) => x.includes(a) ? x.filter((y) => y !== a) : [...x, a]);
  const go = async () => {
    setBusy(true); setErr("");
    try {
      if (installed) await post("/api/skills/attach", { id, agents: pick });
      else await post("/api/skills/install", { id, agents: pick });
      reloadAgents(); onChanged(); toast(installed ? "Skill access saved" : `Installed${pick.length ? ` for ${pick.map(name).join(", ")}` : ""}`); onClose();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const [repo, sub] = [id.split("/").slice(0, 2).join("/"), id.split("/").slice(2).join("/")];
  return <Modal wide title={<span>{p?.name ?? sub} <span className="muted mono" style={{ fontSize: "calc(12px * var(--fs, 1))", fontWeight: 500 }}>{repo}</span></span>} onClose={onClose}
    foot={<><a className="btn" href={`https://github.com/${repo}`} target="_blank" rel="noreferrer">View repo</a>
      <span style={{ flex: 1 }} />
      <button className="btn" onClick={onClose}>Close</button>
      <button className="btn pri" disabled={busy || (!p && !installed)} onClick={go}>{busy ? "Working…" : installed ? "Save access" : pick.length ? `Install for ${pick.length} agent${pick.length > 1 ? "s" : ""}` : "Install"}</button></>}>
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 230px", gap: 18 }}>
      <div>
        <div className="hint" style={{ marginBottom: 8 }}>SKILL.md, fetched from GitHub just now. This is what an agent reads when it loads the skill.</div>
        {err && <div className="err-box">{err}</div>}
        <div className="code" style={{ maxHeight: 460, overflowY: "auto", fontSize: "calc(12px * var(--fs, 1))" }}>{p ? p.md : err ? "" : "Fetching…"}</div>
      </div>
      <div>
        <div className="sec-t">Give it to</div>
        <div className="col" style={{ gap: 6 }}>{llm.map((a) => <label key={a.id} className="row" style={{ cursor: "pointer", fontSize: "calc(13px * var(--fs, 1))" }}>
          <input type="checkbox" checked={pick.includes(a.id)} onChange={() => flip(a.id)} /><Avatar id={a.id} size="xs" />{a.name}<span className="muted" style={{ fontSize: "calc(11.5px * var(--fs, 1))" }}>{a.role}</span></label>)}</div>
        <div className="hint" style={{ marginTop: 14 }}>Agents see only the name and description until they call <span className="mono">use_skill</span>, so an attached skill adds a few tokens per turn, not the whole file.</div>
        {installed && <div className="hint" style={{ marginTop: 10 }}>Installed {new Date(installed.installedAt).toLocaleDateString()} at commit <span className="mono">{installed.sha?.slice(0, 7)}</span> · {installed.files.length} files.</div>}
      </div>
    </div>
  </Modal>;
}

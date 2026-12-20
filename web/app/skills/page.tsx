"use client";
import { useEffect, useState } from "react";
import { Avatar, Empty, Modal, num, Top, useNames } from "@/components/ui";
import { api, del, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Item = { id: string; name: string; repo: string; path: string; description: string; tags: string[]; stars: number; installs: number; updatedAt: string; installed: boolean; listingUrl: string; sourceUrl: string };
type Page = { total: number; catalogSize: number; fetchedAt: string; source: string; items: Item[] };
type Installed = { id: string; name: string; description: string; repo: string; sourceUrl: string; files: string[]; stars: number; installs: number; sha: string; installedAt: number; agents: string[] };
type Cat = { id: string; label: string; count: number };

export default function SkillsPage() {
  const [tab, setTab] = useState<"catalog" | "installed">("catalog");
  const [q, setQ] = useState(""); const [dq, setDq] = useState("");
  const [cat, setCat] = useState(""); const [sort, setSort] = useState("installs");
  const [page, setPage] = useState<Page | null>(null); const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const { data: cats } = useApi<Cat[]>("/api/skills/categories");
  const { data: installed, reload } = useApi<Installed[]>("/api/skills", (e) => e.type.startsWith("skill.") || e.type.startsWith("agent."));
  const [open, setOpen] = useState<{ id: string; installed: boolean } | null>(null);
  const { toast } = useStore();

  useEffect(() => { const t = setTimeout(() => setDq(q), 250); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setOffset(0); }, [dq, cat, sort]);
  useEffect(() => {
    setLoading(true);
    api<Page>(`/api/skills/catalog?q=${encodeURIComponent(dq)}&category=${cat}&sort=${sort}&offset=${offset}`)
      .then((p) => setPage((cur) => offset && cur ? { ...p, items: [...cur.items, ...p.items] } : p)).finally(() => setLoading(false));
  }, [dq, cat, sort, offset, installed]);

  const refresh = async () => { try { const r = await post<{ count: number }>("/api/skills/catalog/refresh"); toast(`Catalog refreshed · ${num(r.count)} skills`); setOffset(0); setDq(dq + ""); } catch (e) { toast((e as Error).message); } };

  return <>
    <Top title="Skills" sub={page ? `${num(page.catalogSize)} skills from the Claude marketplaces catalog · ${installed?.length ?? 0} installed` : "Loading catalog…"}>
      <input className="in" style={{ width: 300 }} placeholder="Search skills, repos, descriptions…" value={q} onChange={(e) => { setQ(e.target.value); setTab("catalog"); }} />
      <button className="btn" onClick={refresh} title="Download the latest catalog from claudemarketplaces.com">Refresh catalog</button>
    </Top>
    <div className="split" style={{ gridTemplateColumns: "230px minmax(0,1fr)" }}>
      <div style={{ borderRight: "1px solid var(--line)", background: "#fff", padding: "16px 10px" }}>
        <button className={`nav-i ${tab === "installed" ? "on" : ""}`} onClick={() => setTab("installed")} style={navStyle(tab === "installed")}>Installed <span className="badge">{installed?.length ?? 0}</span></button>
        <div className="muted" style={{ fontSize: 11, fontWeight: 600, letterSpacing: .6, margin: "16px 10px 6px" }}>CATEGORIES</div>
        <button onClick={() => { setCat(""); setTab("catalog"); }} style={navStyle(tab === "catalog" && !cat)}>All skills <span className="badge">{page ? num(page.catalogSize) : ""}</span></button>
        {cats?.map((c) => <button key={c.id} onClick={() => { setCat(c.id); setTab("catalog"); }} style={navStyle(tab === "catalog" && cat === c.id)}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.label}</span><span className="badge">{num(c.count)}</span></button>)}
      </div>
      <div className="page">
        <div className="card pad" style={{ background: "var(--acc-s)", borderColor: "var(--acc-b)", marginBottom: 16, fontSize: 12.5, lineHeight: 1.55 }} >
          <b>Skills are third-party instructions.</b> The catalog lists every skill on claudemarketplaces.com, which links each one to a public GitHub repo.
          V-Pie downloads a skill only when you install it, shows you its SKILL.md first, and an agent only sees the skills you attach to it. Read a skill before giving it to an agent that can run commands.
        </div>
        {tab === "installed" ? <InstalledList items={installed ?? []} onOpen={(id) => setOpen({ id, installed: true })} reload={reload} />
          : <>
            <div className="row" style={{ marginBottom: 12 }}>
              <b style={{ fontSize: 13.5 }}>{cat ? cats?.find((c) => c.id === cat)?.label : dq ? `Results for “${dq}”` : "All skills"}</b>
              <span className="muted" style={{ fontSize: 12.5 }}>{page ? `${num(page.total)} skills` : ""}</span>
              <div className="seg" style={{ marginLeft: "auto" }}>{[["installs", "Most installed"], ["stars", "Most stars"], ["updated", "Recently updated"]].map(([k, l]) =>
                <button key={k} className={sort === k ? "on" : ""} onClick={() => setSort(k)}>{l}</button>)}</div>
            </div>
            <div className="grid3">{page?.items.map((s) => <SkillCard key={s.id} s={s} cats={cats ?? []} onOpen={() => setOpen({ id: s.id, installed: s.installed })} />)}</div>
            {page && !page.items.length && <Empty title="No skills match">Try fewer words or another category.</Empty>}
            {page && page.items.length < page.total && <div style={{ textAlign: "center", marginTop: 18 }}>
              <button className="btn" disabled={loading} onClick={() => setOffset(page.items.length)}>{loading ? "Loading…" : `Show more (${num(page.total - page.items.length)} left)`}</button></div>}
            {page && <div className="hint" style={{ marginTop: 22, textAlign: "center" }}>Catalog from <a className="tag" href="https://claudemarketplaces.com/" target="_blank" rel="noreferrer">claudemarketplaces.com</a> · fetched {page.fetchedAt ? new Date(page.fetchedAt).toLocaleDateString() : "—"} · skills belong to their authors; check each repo's license.</div>}
          </>}
      </div>
    </div>
    {open && <SkillModal id={open.id} installed={(installed ?? []).find((s) => s.id === open.id)} onClose={() => setOpen(null)} onChanged={() => { reload(); }} />}
  </>;
}
const navStyle = (on: boolean): React.CSSProperties => ({ display: "flex", width: "100%", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 7, fontSize: 12.5,
  fontWeight: on ? 600 : 500, background: on ? "var(--acc-s)" : undefined, color: on ? "var(--acc)" : "var(--ink2)", textAlign: "left" });

function SkillCard({ s, cats, onOpen }: { s: Item; cats: Cat[]; onOpen: () => void }) {
  const label = cats.find((c) => s.tags.includes(c.id))?.label;
  return <div className="card sk acard" onClick={onOpen}>
    <div className="row"><b style={{ fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</b>{s.installed && <span className="chip c-green" style={{ marginLeft: "auto" }}>Installed</span>}</div>
    <div className="muted mono" style={{ fontSize: 11, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.repo}</div>
    <div className="d">{s.description}</div>
    <div className="f">{label && <span className="chip">{label}</span>}<span>↓ {num(s.installs)}</span><span>★ {num(s.stars)}</span></div>
  </div>;
}

function InstalledList({ items, onOpen, reload }: { items: Installed[]; onOpen: (id: string) => void; reload: () => void }) {
  if (!items.length) return <Empty title="No skills installed">Pick one from the catalog, read it, and install it for the agents that need it.</Empty>;
  return <div className="card"><table className="tbl"><thead><tr><th>Skill</th><th>Source</th><th>Files</th><th>Attached to</th><th>Installed</th><th /></tr></thead><tbody>
    {items.map((s) => <tr key={s.id} className="click" onClick={() => onOpen(s.id)}>
      <td><b>{s.name}</b><div className="hint" style={{ maxWidth: 380, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.description}</div></td>
      <td className="mono" style={{ fontSize: 11.5 }}>{s.repo}<div className="muted">@{s.sha?.slice(0, 7)}</div></td>
      <td>{s.files.length}</td>
      <td>{s.agents.length ? <div className="stack">{s.agents.map((a) => <Avatar key={a} id={a} size="xs" />)}</div> : <span className="muted">No agents</span>}</td>
      <td className="muted">{new Date(s.installedAt).toLocaleDateString()}</td>
      <td><button className="btn sm danger" onClick={async (e) => { e.stopPropagation(); if (confirm(`Uninstall ${s.name}?`)) { await del(`/api/skills?id=${encodeURIComponent(s.id)}`); reload(); } }}>Uninstall</button></td>
    </tr>)}</tbody></table></div>;
}

function SkillModal({ id, installed, onClose, onChanged }: { id: string; installed?: Installed; onClose: () => void; onChanged: () => void }) {
  const { agents, reloadAgents, toast } = useStore();
  const name = useNames();
  const [p, setP] = useState<{ md: string; name: string; description: string; repo: string; path: string } | null>(null);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const llm = agents.filter((a) => a.kind === "llm");
  const [pick, setPick] = useState<string[]>(installed?.agents ?? []);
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
  return <Modal wide title={<span>{p?.name ?? sub} <span className="muted mono" style={{ fontSize: 12, fontWeight: 500 }}>{repo}</span></span>} onClose={onClose}
    foot={<><a className="btn" href={`https://github.com/${repo}`} target="_blank" rel="noreferrer">View repo</a>
      <span style={{ flex: 1 }} />
      <button className="btn" onClick={onClose}>Close</button>
      <button className="btn pri" disabled={busy || (!p && !installed)} onClick={go}>{busy ? "Working…" : installed ? "Save access" : pick.length ? `Install for ${pick.length} agent${pick.length > 1 ? "s" : ""}` : "Install"}</button></>}>
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 230px", gap: 18 }}>
      <div>
        <div className="hint" style={{ marginBottom: 8 }}>SKILL.md, fetched from GitHub just now. This is what an agent reads when it loads the skill.</div>
        {err && <div className="err-box">{err}</div>}
        <div className="code" style={{ maxHeight: 460, overflowY: "auto", fontSize: 12 }}>{p ? p.md : err ? "" : "Fetching…"}</div>
      </div>
      <div>
        <div className="sec-t">Give it to</div>
        <div className="col" style={{ gap: 6 }}>{llm.map((a) => <label key={a.id} className="row" style={{ cursor: "pointer", fontSize: 13 }}>
          <input type="checkbox" checked={pick.includes(a.id)} onChange={() => flip(a.id)} /><Avatar id={a.id} size="xs" />{a.name}<span className="muted" style={{ fontSize: 11.5 }}>{a.role}</span></label>)}</div>
        <div className="hint" style={{ marginTop: 14 }}>Agents see only the name and description until they call <span className="mono">use_skill</span>, so an attached skill adds a few tokens per turn, not the whole file.</div>
        {installed && <div className="hint" style={{ marginTop: 10 }}>Installed {new Date(installed.installedAt).toLocaleDateString()} at commit <span className="mono">{installed.sha?.slice(0, 7)}</span> · {installed.files.length} files.</div>}
      </div>
    </div>
  </Modal>;
}

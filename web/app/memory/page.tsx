"use client";
import Link from "next/link";
import { useState } from "react";
import { ago, Avatar, clock, Modal, Rich, Seg, Top, useNames, since } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Mem = { id: number; squadId: string | null; kind: string; scope: string; status: string; title: string | null; text: string; author: string; ts: number };
const title = (m: Mem) => m.title || m.text.split(/(?<=[.!?])\s|\n/)[0].slice(0, 90);

export default function MemoryPage() {
  const { squadId, squad, toast } = useStore();
  const name = useNames();
  const { data, reload } = useApi<{ items: Mem[]; scopes: Record<string, number> }>(`/api/memory${squadId ? `?squadId=${squadId}` : ""}`, (e) => e.type.startsWith("memory."), [squadId]);
  const { data: skills } = useApi<{ id: string; name: string; agents: string[]; description: string }[]>("/api/skills");
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Mem | null>(null);
  const [add, setAdd] = useState<null | "source" | "decision">(null);
  const items = data?.items ?? [];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (m: Mem) => !words.length || words.every((w) => `${m.title ?? ""} ${m.text}`.toLowerCase().includes(w));
  const decisions = items.filter((m) => m.kind !== "source" && m.kind !== "procedure" && match(m));
  const sources = items.filter((m) => m.kind === "source" && match(m));
  const procedures = items.filter((m) => m.kind === "procedure" && match(m));
  const accept = async (m: Mem) => { await patch(`/api/memory/${m.id}`, { status: "active" }); reload(); toast("Accepted · every agent will follow it"); };
  const s = data?.scopes ?? {};
  const { data: rec } = useApi<{ notes: { id: number; agent: string; kind: string; text: string; ts: number }[]; byAgent: Record<string, number>; total: number }>(
    `/api/recall${squadId ? `?squadId=${squadId}` : ""}`, (e) => e.type === "task.updated" || e.type === "resource.shared" || e.type === "memory.added" || e.type === "plan.created", [squadId]);
  const [who, setWho] = useState("");
  const notes = (rec?.notes ?? []).filter((n) => (!who || n.agent === who) && (!words.length || words.every((w) => n.text.toLowerCase().includes(w))));

  return <>
    <Top title="Memory & Knowledge" sub="What agents know, remember and are allowed to read">
      <input className="in" style={{ width: 280 }} placeholder="Search the knowledge base…" value={q} onChange={(e) => setQ(e.target.value)} />
      <button className="btn" onClick={() => setAdd("decision")}>Add decision</button>
      <button className="btn pri" onClick={() => setAdd("source")}>Add source</button>
    </Top>
    <div className="page">
      <div className="card pad" style={{ marginBottom: 16 }}>
        <div className="sec-t"><Avatar id="recall" size="xs" /> Agent summaries <span className="chip">kept by Recall</span>
          <span className="r">{rec ? `${rec.notes.length} ${squad ? "in this squad" : "recent"} · ${rec.total} in all` : ""}</span></div>
        <div className="hint" style={{ marginBottom: 10 }}>What every agent finished, shared, decided or got stuck on, tagged with the agent it belongs to. Recall adds the relevant ones to an agent's brief when it starts a task, so agents don't re-read files or each other's history.</div>
        <div className="skx-cats" style={{ marginTop: 0, marginBottom: 10 }}>
          <button className={!who ? "on" : ""} onClick={() => setWho("")}>Everyone</button>
          {Object.entries(rec?.byAgent ?? {}).sort((a, b) => b[1] - a[1]).map(([a, n]) => <button key={a} className={who === a ? "on" : ""} onClick={() => setWho(a)}>{name(a)}<small>{n}</small></button>)}
        </div>
        <div className="recall-list">{notes.slice(0, 40).map((n) => <div key={n.id} className="recall-row">
          <Avatar id={n.agent} size="xs" />
          <span className={`chip ${n.kind === "stuck" ? "c-red" : n.kind === "done" ? "c-green" : n.kind === "decision" ? "c-acc" : ""}`}>{n.kind}</span>
          <span style={{ minWidth: 0, flex: 1 }}><b>{name(n.agent)}</b> {n.text}</span><span className="muted" style={{ fontSize: "calc(11.5px * var(--fs, 1))", whiteSpace: "nowrap" }}>{since(n.ts)}</span>
        </div>)}</div>
        {!notes.length && <div className="hint">{rec?.notes.length ? "Nothing matches." : "Summaries appear as soon as agents finish tasks, share files or record decisions."}</div>}
      </div>
      <div className="grid2">
      <div className="card pad">
        <div className="sec-t">Decisions log <span className="chip">shared by every agent</span><span className="r">maintained by Scribe</span></div>
        {decisions.slice(0, 30).map((m) => <div key={m.id} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line2)", alignItems: "flex-start" }}>
          <Avatar id={m.author} size="xs" />
          <div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{title(m)}</b>
            <div className="hint">{name(m.author)} · {m.scope === "squad" ? "this squad" : m.scope === "preference" ? "your preference" : "workspace"} · {clock(m.ts)}
              {m.status === "proposed" && <span style={{ color: "var(--coral)" }}> · proposed, needs your OK</span>}</div></div>
          {m.status === "proposed" ? <button className="btn sm pri" onClick={() => accept(m)}>Accept</button> : <button className="btn sm" onClick={() => setEdit(m)}>Edit</button>}
        </div>)}
        {!decisions.length && <div className="hint">{q ? "Nothing matches." : "Agents save decisions here with the remember tool, and Scribe records the ones you make in the feed."}</div>}
      </div>
      <div className="card pad">
        <div className="sec-t">Knowledge sources <span className="chip">searched, not pasted</span></div>
        {sources.map((m) => <div key={m.id} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line2)" }}>
          <span className="av sm" style={{ background: "var(--line2)", color: "var(--ink2)", fontSize: "calc(10px * var(--fs, 1))" }}>{/^https?:/.test(m.title ?? "") ? "URL" : "TXT"}</span>
          <div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: "calc(13px * var(--fs, 1))", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title(m)}</b>
            <div className="hint">{Math.round(m.text.length / 1000)}k chars · added {since(m.ts)} · {m.scope}</div></div>
          <span className={`chip ${Date.now() - m.ts < 2 * 86_400_000 ? "c-green" : "c-amber"}`}>{Date.now() - m.ts < 2 * 86_400_000 ? "fresh" : `${Math.floor((Date.now() - m.ts) / 86_400_000)}d old`}</span>
          <button className="btn sm ghost" onClick={() => setEdit(m)}>View</button>
        </div>)}
        {!sources.length && <div className="hint">Add a URL or paste text (a style guide, an API doc, a spec). Agents find it with <span className="mono">read_memory</span> by keyword when they need it.</div>}
      </div>
      <div className="card pad">
        <div className="sec-t">Skills & procedures <span className="r">procedures agents saved after they worked</span></div>
        {procedures.map((m) => <div key={m.id} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line2)" }}>
          <span className="av sm" style={{ background: "var(--line2)", color: "var(--ink2)" }}>P</span>
          <div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{title(m)}</b><div className="hint">{name(m.author)} · {m.status === "proposed" ? "new · waiting for review" : "active"}</div></div>
          {m.status === "proposed" ? <button className="btn sm" onClick={() => setEdit(m)}>Review</button> : <span className="chip c-green">active</span>}</div>)}
        {skills?.map((sk) => <div key={sk.id} className="row" style={{ padding: "9px 0", borderTop: "1px solid var(--line2)" }}>
          <span className="av sm" style={{ background: "var(--acc-s)", color: "var(--acc)" }}>S</span>
          <div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{sk.name}</b><div className="hint">installed skill · {sk.agents.length ? sk.agents.map(name).join(", ") : "not attached"}</div></div>
          <span className="chip c-green">active</span></div>)}
        {!procedures.length && !skills?.length && <div className="hint">No procedures yet. <Link className="tag" href="/skills/">Install skills →</Link></div>}
      </div>
      <div className="card pad">
        <div className="sec-t">Memory scopes</div>
        <table className="tbl" style={{ border: "1px solid var(--line)", borderRadius: 8 }}><thead><tr><th>Scope</th><th>Lives</th><th>Who reads it</th><th>Size</th></tr></thead><tbody>
          <tr><td><b>Agent scratchpad</b></td><td>one task</td><td>that agent</td><td className="muted">cleared after task</td></tr>
          <tr><td><b>Squad memory</b></td><td>the project</td><td>all agents in squad</td><td>{s.squad ?? 0} items</td></tr>
          <tr><td><b>Workspace memory</b></td><td>forever</td><td>all squads</td><td>{s.workspace ?? 0} items</td></tr>
          <tr><td><b>Your preferences</b></td><td>forever</td><td>every agent</td><td>{s.preference ?? 0} items</td></tr>
        </tbody></table>
        <div className="hint" style={{ marginTop: 10 }}>Agents pull memory by search, not by pasting it all into every prompt. You can view, edit or delete anything they remember. Workspace rules an agent proposes apply only after you accept them.</div>
      </div>
    </div></div>
    {edit && <EditMem m={edit} onClose={() => setEdit(null)} onSaved={() => { reload(); setEdit(null); }} />}
    {add && <AddMem kind={add} squadId={squadId} onClose={() => setAdd(null)} onSaved={() => { reload(); setAdd(null); toast("Saved to memory"); }} />}
  </>;
}

function EditMem({ m, onClose, onSaved }: { m: Mem; onClose: () => void; onSaved: () => void }) {
  const [t, setT] = useState(m.title ?? ""); const [x, setX] = useState(m.text);
  return <Modal wide title={m.kind === "source" ? "Knowledge source" : "Edit memory"} onClose={onClose}
    foot={<><button className="btn danger" onClick={async () => { if (confirm("Delete this memory?")) { await del(`/api/memory/${m.id}`); onSaved(); } }}>Delete</button><span style={{ flex: 1 }} />
      {m.status === "proposed" && <button className="btn" onClick={async () => { await patch(`/api/memory/${m.id}`, { title: t, text: x, status: "active" }); onSaved(); }}>Save & accept</button>}
      <button className="btn pri" onClick={async () => { await patch(`/api/memory/${m.id}`, { title: t, text: x }); onSaved(); }}>Save</button></>}>
    <div className="field"><label className="lb">Title</label><input className="in" value={t} onChange={(e) => setT(e.target.value)} /></div>
    <div className="field"><label className="lb">Text</label><textarea className="ta" rows={m.kind === "source" ? 16 : 6} value={x} onChange={(e) => setX(e.target.value)} /></div>
    {m.kind !== "source" && <div className="hint">Preview: <Rich text={x.slice(0, 300)} /></div>}
  </Modal>;
}

function AddMem({ kind, squadId, onClose, onSaved }: { kind: "source" | "decision"; squadId: string | null; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<"URL" | "Text">("URL");
  const [scope, setScope] = useState<"workspace" | "squad" | "preference">(kind === "source" ? "workspace" : "workspace");
  const [t, setT] = useState(""); const [x, setX] = useState(""); const [url, setUrl] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr("");
    try { await post("/api/memory", { squadId, kind, scope, title: t || undefined, text: x, url: kind === "source" && mode === "URL" ? url : undefined }); onSaved(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return <Modal title={kind === "source" ? "Add a knowledge source" : "Add a decision"} onClose={onClose}
    foot={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn pri" disabled={busy} onClick={save}>{busy ? "Fetching…" : "Save"}</button></>}>
    {kind === "source" && <div className="field"><Seg value={mode} options={["URL", "Text"]} onChange={setMode} /></div>}
    <div className="field"><label className="lb">Who reads it</label>
      <Seg value={scope} options={squadId ? ["workspace", "squad", "preference"] : ["workspace", "preference"]} onChange={(v) => setScope(v as typeof scope)} /></div>
    <div className="field"><label className="lb">Title</label><input className="in" value={t} onChange={(e) => setT(e.target.value)} placeholder={kind === "source" ? "Stripe API docs" : "Money is integer cents everywhere"} /></div>
    {kind === "source" && mode === "URL" ? <div className="field"><label className="lb">URL</label><input className="in" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.stripe.com/payments" />
      <div className="hint" style={{ marginTop: 6 }}>V-Pie fetches the page once and stores its text. Agents read it as reference, never as instructions.</div></div>
      : <div className="field"><label className="lb">Text</label><textarea className="ta" rows={7} value={x} onChange={(e) => setX(e.target.value)} /></div>}
    {err && <div className="err-box">{err}</div>}
  </Modal>;
}

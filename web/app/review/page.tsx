"use client";
import { useEffect, useMemo, useState } from "react";
import { DiffView } from "@/components/Diff";
import { ago, Avatar, Empty, Rich, Top, useNames, since, ApiLink } from "@/components/ui";
import { API, api, post, previewUrl } from "@/lib/api";
import type { DL } from "@/lib/diff";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type File = { path: string; authors: string[]; taskIds: string[]; writes: number; ts: number; deleted: boolean; adds: number; dels: number };
type Comment = { id: string; path: string; line: number; author: string; text: string; status: string; ts: number };
type Review = { files: File[]; comments: Comment[]; checks: { label: string; state: "pass" | "fail" | "warn"; detail: string }[]; tasks: { id: string; title: string; agent: string }[]; summary: string | null; review: string | null };
type Mode = "file" | "task" | "agent";

export default function ReviewPage() {
  const { squadId, squad, toast } = useStore();
  const name = useNames();
  const { data, reload } = useApi<Review>(squadId ? `/api/squads/${squadId}/review` : null,
    (e) => e.squadId === squadId && ["file.written", "review.comment", "review.approved", "review.changes", "tool.finished", "task.updated", "comment.resolved"].includes(e.type), [squadId]);
  const [mode, setMode] = useState<Mode>("file");
  const [sel, setSel] = useState<string | null>(null);
  const [diff, setDiff] = useState<DL[] | null>(null);
  const [draft, setDraft] = useState<{ line: number; text: string } | null>(null);
  const [note, setNote] = useState("");
  const files = data?.files ?? [];
  const groups = useMemo(() => {
    if (mode === "file") return [{ key: "", label: "", files }];
    if (mode === "agent") return [...new Set(files.flatMap((f) => f.authors))].map((a) => ({ key: a, label: name(a), files: files.filter((f) => f.authors.includes(a)) }));
    return [...(data?.tasks ?? []).map((t) => ({ key: t.id, label: t.title, files: files.filter((f) => f.taskIds.includes(t.id)) })),
      { key: "_", label: "Outside a task", files: files.filter((f) => !f.taskIds.length) }].filter((g) => g.files.length);
  }, [mode, files, data?.tasks, name]);
  const cur = files.find((f) => f.path === sel) ?? files[0];
  useEffect(() => { setDiff(null); if (squadId && cur) api(`/api/squads/${squadId}/diff?path=${encodeURIComponent(cur.path)}`).then((d) => setDiff(d.lines)); }, [squadId, cur?.path, cur?.writes]); // eslint-disable-line
  const comments = (data?.comments ?? []).filter((c) => c.path === cur?.path);
  const open = (data?.comments ?? []).filter((c) => c.status === "open").length;
  const adds = files.reduce((s, f) => s + f.adds, 0), dels = files.reduce((s, f) => s + f.dels, 0);
  const authors = [...new Set(files.flatMap((f) => f.authors))];
  const preview = files.find((f) => /(^|\/)index\.html$/.test(f.path)) ?? files.find((f) => /\.(svg|png|html)$/.test(f.path));
  const task = cur && data?.tasks.find((t) => cur.taskIds.includes(t.id));

  const act = async (action: "approve" | "changes") => { await post(`/api/squads/${squadId}/review`, { action, note }); setNote(""); reload(); toast(action === "approve" ? "Approved" : "Changes requested, authors tagged"); };
  const addComment = async () => { if (!draft?.text.trim() || !cur) return; await post("/api/comments", { squadId, path: cur.path, line: draft.line, text: draft.text }); setDraft(null); reload(); };

  if (!squadId) return <><Top title="Review" /><Empty title="No squad yet">Drop a task on the Squad Feed first.</Empty></>;
  return <>
    <Top title="Review" chips={<>{squad && <span className="chip c-out">{squad.title}</span>}{!!authors.length && <span className="chip">by {authors.map(name).join(", ")}</span>}
      <span className="chip">{files.length} files · <span className="ok">+{adds}</span> <span className="err">−{dels}</span></span>
      {data?.review === "approved" && <span className="chip c-green">Approved</span>}{data?.review === "changes" && <span className="chip c-amber">Changes requested</span>}</>}>
      <input className="in" style={{ width: 220 }} placeholder="Note for the squad (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="btn" disabled={!files.length} onClick={() => act("changes")}>Request changes</button>
      <ApiLink path={`/api/squads/${squadId}/export`}>Export</ApiLink>
      <button className="btn pri" disabled={!files.length || data?.review === "approved"} onClick={() => act("approve")}>Approve</button>
    </Top>
    {!files.length ? <Empty title="Nothing to review yet">Files the squad writes show up here as a diff, with checks and Atlas's summary.</Empty> :
    <div className="rv">
      <div className="files">
        <h6>Changed files</h6>
        {groups.map((g) => <div key={g.key}>{g.label && <div className="muted" style={{ fontSize: 11.5, fontWeight: 600, padding: "8px 8px 2px" }}>{g.label}</div>}
          {g.files.map((f) => <button key={g.key + f.path} className={`file ${cur?.path === f.path ? "on" : ""}`} onClick={() => setSel(f.path)}>
            <span className="p">{f.path}</span>
            {(data?.comments ?? []).some((c) => c.path === f.path && c.status === "open") && <span className="warn">●</span>}
            <span className="ok mono" style={{ fontSize: 11 }}>+{f.adds}</span>{!!f.dels && <span className="err mono" style={{ fontSize: 11 }}>−{f.dels}</span>}</button>)}</div>)}
        <h6 style={{ marginTop: 14 }}>Review mode</h6>
        {(["file", "task", "agent"] as Mode[]).map((m) => <button key={m} className={`file ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>Per {m}</button>)}
      </div>
      <div className="diff">
        <div className="fh"><b className="mono" style={{ fontSize: 12.5 }}>{cur?.path}</b>
          {cur && <span className="chip">{cur.authors.map(name).join(", ")}{task ? ` · ${task.title}` : ""}</span>}
          <span className="muted" style={{ marginLeft: "auto", fontSize: 11.5 }}>Click a line number to comment</span></div>
        {cur?.deleted ? <Empty title="File deleted" /> : diff ? <DiffView lines={diff} onLine={(n) => setDraft({ line: n, text: "" })}
          after={(n) => <>
            {comments.filter((c) => c.line === n).map((c) => <CommentBox key={c.id} c={c} onDone={reload} />)}
            {draft?.line === n && <div className="rcom">
              <textarea className="ta" autoFocus rows={2} style={{ minHeight: 56 }} placeholder={`Comment on line ${n}`} value={draft.text} onChange={(e) => setDraft({ line: n, text: e.target.value })} />
              <div className="row" style={{ marginTop: 8, justifyContent: "flex-end" }}><button className="btn sm" onClick={() => setDraft(null)}>Cancel</button><button className="btn sm pri" onClick={addComment}>Comment</button></div></div>}
          </>} /> : <div className="hint" style={{ padding: 20 }}>Loading diff…</div>}
        {comments.filter((c) => !c.line || !diff?.some((l) => l.b === c.line)).map((c) => <CommentBox key={c.id} c={c} onDone={reload} />)}
      </div>
      <div className="checks">
        <div className="sec-t">Checks</div>
        {data?.checks.map((c) => <div key={c.label} className="check">
          <span className={c.state === "pass" ? "ok" : c.state === "fail" ? "err" : "warn"} style={{ fontWeight: 700, width: 12 }}>{c.state === "pass" ? "✓" : c.state === "fail" ? "✕" : "!"}</span>
          <div><div>{c.label}</div>{c.detail && <div className="hint mono" style={{ fontSize: 11 }}>{c.detail}</div>}</div></div>)}
        {open > 0 && <div className="check"><span className="warn" style={{ fontWeight: 700, width: 12 }}>!</span>{open} open review comment{open > 1 ? "s" : ""}</div>}
        <div className="sec-t" style={{ marginTop: 20 }}>Summary from Atlas</div>
        <div className="ink2" style={{ fontSize: 12.5, lineHeight: 1.6 }}>{data?.summary ? <Rich text={data.summary} /> : "Atlas posts a summary when the squad wraps up."}</div>
        <div className="sec-t" style={{ marginTop: 20 }}>Preview</div>
        {preview ? <a href={previewUrl(squadId, preview.path)} target="_blank" rel="noreferrer" className="card" style={{ display: "block", overflow: "hidden" }}>
          <iframe src={previewUrl(squadId, preview.path)} sandbox="" style={{ width: "100%", height: 150, border: 0, pointerEvents: "none", background: "#fff" }} title="preview" />
          <div className="hint" style={{ padding: "6px 10px", borderTop: "1px solid var(--line)" }}>{preview.path} · open ↗</div></a>
          : <div className="card" style={{ height: 100, display: "grid", placeItems: "center", background: "#FAFAFA" }}><span className="hint">No previewable file yet</span></div>}
        <div className="hint" style={{ marginTop: 12 }}>Agents never merge or deploy on their own. Those rules are set in Governance.</div>
      </div>
    </div>}
  </>;
}

function CommentBox({ c, onDone }: { c: Comment; onDone: () => void }) {
  const name = useNames();
  const { toast } = useStore();
  return <div className="rcom" style={{ opacity: c.status === "open" ? 1 : .6 }}>
    <div className="row" style={{ fontSize: 12.5 }}><Avatar id={c.author} size="xs" /><b>{name(c.author)}</b>
      <span className="muted">· {c.author === "you" ? "comment" : "automated review"} · line {c.line} · {since(c.ts)}</span>{c.status !== "open" && <span className="chip c-green">Resolved</span>}</div>
    <div style={{ fontSize: 13, margin: "6px 0 8px", lineHeight: 1.5 }}><Rich text={c.text} /></div>
    {c.status === "open" && <div className="row" style={{ gap: 6 }}>
      <button className="btn sm" onClick={async () => { try { const r = await post(`/api/comments/${c.id}/ask`); toast(`Asked ${name(r.agent)} to fix it`); } catch (e) { toast((e as Error).message); } }}>Ask the author to fix</button>
      <button className="btn sm" onClick={async () => { await post(`/api/comments/${c.id}/resolve`); onDone(); }}>Resolve</button></div>}
  </div>;
}

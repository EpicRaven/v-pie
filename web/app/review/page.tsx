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
  const [fq, setFq] = useState("");
  const [view, setView] = useState<"diff" | "rendered">("diff");
  const [viewed, setViewed] = useState<Record<string, number>>({});
  useEffect(() => { try { setViewed(JSON.parse(localStorage.getItem(`vpie.viewed.${squadId}`) ?? "{}")); } catch { setViewed({}); } }, [squadId]);
  const markViewed = (path: string, writes: number, on: boolean) => setViewed((v) => {
    const n = { ...v }; if (on) n[path] = writes; else delete n[path];
    localStorage.setItem(`vpie.viewed.${squadId}`, JSON.stringify(n)); return n;
  });
  const allFiles = data?.files ?? [];
  const files = fq ? allFiles.filter((f) => f.path.toLowerCase().includes(fq.toLowerCase())) : allFiles;
  // A file counts as viewed until an agent writes it again.
  const isViewed = (f: File) => viewed[f.path] !== undefined && viewed[f.path] >= f.writes;
  const groups = useMemo(() => {
    if (mode === "file") return [{ key: "", label: "", files }];
    if (mode === "agent") return [...new Set(files.flatMap((f) => f.authors))].map((a) => ({ key: a, label: name(a), files: files.filter((f) => f.authors.includes(a)) }));
    return [...(data?.tasks ?? []).map((t) => ({ key: t.id, label: t.title, files: files.filter((f) => f.taskIds.includes(t.id)) })),
      { key: "_", label: "Outside a task", files: files.filter((f) => !f.taskIds.length) }].filter((g) => g.files.length);
  }, [mode, files, data?.tasks, name]);
  const cur = allFiles.find((f) => f.path === sel) ?? files[0];
  const order = groups.flatMap((g) => g.files.map((f) => f.path));
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, select") || e.metaKey || e.ctrlKey) return;
      const i = cur ? order.indexOf(cur.path) : -1;
      if (e.key === "j" || e.key === "ArrowDown" && e.altKey) { const n = order[Math.min(order.length - 1, i + 1)]; if (n) setSel(n); }
      else if (e.key === "k" || e.key === "ArrowUp" && e.altKey) { const n = order[Math.max(0, i - 1)]; if (n) setSel(n); }
      else if (e.key === "v" && cur) markViewed(cur.path, cur.writes, !isViewed(cur));
    };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const renderable = cur && /\.(html?|svg|png|jpe?g|gif|webp|md)$/i.test(cur.path) && !cur.deleted;
  useEffect(() => { if (!renderable) setView("diff"); }, [renderable]);
  useEffect(() => { setDiff(null); if (squadId && cur) api(`/api/squads/${squadId}/diff?path=${encodeURIComponent(cur.path)}`).then((d) => setDiff(d.lines)); }, [squadId, cur?.path, cur?.writes]); // eslint-disable-line
  const comments = (data?.comments ?? []).filter((c) => c.path === cur?.path);
  const open = (data?.comments ?? []).filter((c) => c.status === "open").length;
  const nViewed = allFiles.filter(isViewed).length;
  const failing = (data?.checks ?? []).filter((c) => c.state === "fail").length, warns = (data?.checks ?? []).filter((c) => c.state === "warn").length;
  const verdict = !allFiles.length ? null : failing ? { tone: "bad", text: `${failing} check${failing > 1 ? "s" : ""} failing` }
    : open ? { tone: "warn", text: `${open} open comment${open > 1 ? "s" : ""}` } : nViewed < allFiles.length ? { tone: "warn", text: `${allFiles.length - nViewed} file${allFiles.length - nViewed > 1 ? "s" : ""} not viewed yet` }
    : { tone: "ok", text: warns ? "Ready, with warnings" : "Ready to approve" };
  const askAll = async () => {
    const list = (data?.comments ?? []).filter((c) => c.status === "open");
    let n = 0; for (const c of list) { try { await post(`/api/comments/${c.id}/ask`); n++; } catch { /* already asked or author gone */ } }
    toast(n ? `Asked the authors to fix ${n} comment${n > 1 ? "s" : ""}` : "Nothing to send");
  };
  const adds = files.reduce((s, f) => s + f.adds, 0), dels = files.reduce((s, f) => s + f.dels, 0);
  const authors = [...new Set(files.flatMap((f) => f.authors))];
  const preview = files.find((f) => /(^|\/)index\.html$/.test(f.path)) ?? files.find((f) => /\.(svg|png|html)$/.test(f.path));
  const task = cur && data?.tasks.find((t) => cur.taskIds.includes(t.id));

  const act = async (action: "approve" | "changes") => { await post(`/api/squads/${squadId}/review`, { action, note }); setNote(""); reload(); toast(action === "approve" ? "Approved" : "Changes requested, authors tagged"); };
  const addComment = async () => { if (!draft?.text.trim() || !cur) return; await post("/api/comments", { squadId, path: cur.path, line: draft.line, text: draft.text }); setDraft(null); reload(); };

  if (!squadId) return <><Top title="Review" /><div className="page"><div className="card"><Empty title="No squad yet">Drop a task on the Squad Feed first; its changes show up here as diffs, with checks and a summary.</Empty></div></div></>;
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
        <input className="in" placeholder="Filter files…" value={fq} onChange={(e) => setFq(e.target.value)} style={{ marginBottom: 8 }} />
        <div className="rv-prog"><div className="row" style={{ justifyContent: "space-between", fontSize: "calc(11.5px * var(--fs, 1))" }}><span className="muted">Viewed</span><b>{nViewed}/{allFiles.length}</b></div>
          <div className="bar"><i style={{ width: `${allFiles.length ? (nViewed / allFiles.length) * 100 : 0}%`, background: nViewed === allFiles.length ? "#16A34A" : undefined }} /></div></div>
        <h6>Changed files</h6>
        {groups.map((g) => <div key={g.key}>{g.label && <div className="muted" style={{ fontSize: "calc(11.5px * var(--fs, 1))", fontWeight: 600, padding: "8px 8px 2px" }}>{g.label}</div>}
          {g.files.map((f) => <button key={g.key + f.path} className={`file ${cur?.path === f.path ? "on" : ""} ${isViewed(f) ? "viewed" : ""}`} onClick={() => setSel(f.path)}>
            <span className={`vw ${isViewed(f) ? "on" : ""}`}>{isViewed(f) ? "✓" : ""}</span><span className="p">{f.path}</span>
            {(data?.comments ?? []).some((c) => c.path === f.path && c.status === "open") && <span className="warn">●</span>}
            <span className="ok mono" style={{ fontSize: "calc(11px * var(--fs, 1))" }}>+{f.adds}</span>{!!f.dels && <span className="err mono" style={{ fontSize: "calc(11px * var(--fs, 1))" }}>−{f.dels}</span>}</button>)}</div>)}
        <h6 style={{ marginTop: 14 }}>Review mode</h6>
        {(["file", "task", "agent"] as Mode[]).map((m) => <button key={m} className={`file ${mode === m ? "on" : ""}`} onClick={() => setMode(m)}>Per {m}</button>)}
      </div>
      <div className="diff">
        <div className="fh"><b className="mono fh-path" title={cur?.path}>{cur?.path}</b>
          {cur && <span className="chip fh-chip">{cur.authors.map(name).join(", ")}{task ? ` · ${task.title}` : ""}</span>}
          <span className="row" style={{ marginLeft: "auto", gap: 8 }}>
            {renderable && <div className="seg"><button className={view === "diff" ? "on" : ""} onClick={() => setView("diff")}>Diff</button><button className={view === "rendered" ? "on" : ""} onClick={() => setView("rendered")}>Rendered</button></div>}
            {cur && <label className="vw-toggle" title="Mark as viewed (v)"><input type="checkbox" checked={isViewed(cur)} onChange={(e) => markViewed(cur.path, cur.writes, e.target.checked)} />Viewed</label>}
          </span></div>
        <div className="hint" style={{ padding: "6px 14px" }}>Click a line number to comment · <span className="kbd">j</span>/<span className="kbd">k</span> next/previous file · <span className="kbd">v</span> mark viewed</div>
        {cur?.deleted ? <Empty title="File deleted" /> : view === "rendered" && cur ? <div className="rv-render">
          {/\.(png|jpe?g|gif|webp|svg)$/i.test(cur.path) ? <div className="art-img"><img src={previewUrl(squadId, cur.path)} alt={cur.path} /></div>
            : /\.md$/i.test(cur.path) ? <MdPreview url={previewUrl(squadId, cur.path)} />
            : <iframe className="art-frame" style={{ height: "70vh" }} src={previewUrl(squadId, cur.path)} sandbox="allow-scripts" title={cur.path} />}</div>
        : diff ? <DiffView lines={diff} onLine={(n) => setDraft({ line: n, text: "" })}
          after={(n) => <>
            {comments.filter((c) => c.line === n).map((c) => <CommentBox key={c.id} c={c} onDone={reload} />)}
            {draft?.line === n && <div className="rcom">
              <textarea className="ta" autoFocus rows={2} style={{ minHeight: 56 }} placeholder={`Comment on line ${n}`} value={draft.text} onChange={(e) => setDraft({ line: n, text: e.target.value })} />
              <div className="row" style={{ marginTop: 8, justifyContent: "flex-end" }}><button className="btn sm" onClick={() => setDraft(null)}>Cancel</button><button className="btn sm pri" onClick={addComment}>Comment</button></div></div>}
          </>} /> : <div className="hint" style={{ padding: 20 }}>Loading diff…</div>}
        {comments.filter((c) => !c.line || !diff?.some((l) => l.b === c.line)).map((c) => <CommentBox key={c.id} c={c} onDone={reload} />)}
      </div>
      <div className="checks">
        {verdict && <div className={`verdict ${verdict.tone}`}><span className="vd-ic">{verdict.tone === "ok" ? "✓" : verdict.tone === "bad" ? "✕" : "!"}</span>
          <div><b>{verdict.text}</b><div className="hint">{allFiles.length} files · {data?.checks.filter((c) => c.state === "pass").length ?? 0}/{data?.checks.length ?? 0} checks pass · {open} open comments</div></div></div>}
        {open > 0 && <button className="btn sm" style={{ width: "100%", marginBottom: 12 }} onClick={askAll}>{open > 1 ? `Ask authors to fix all ${open} comments` : "Ask the author to fix the open comment"}</button>}
        <div className="sec-t">Checks</div>
        {data?.checks.map((c) => <div key={c.label} className="check">
          <span className={c.state === "pass" ? "ok" : c.state === "fail" ? "err" : "warn"} style={{ fontWeight: 700, width: 12 }}>{c.state === "pass" ? "✓" : c.state === "fail" ? "✕" : "!"}</span>
          <div><div>{c.label}</div>{c.detail && <div className="hint mono" style={{ fontSize: "calc(11px * var(--fs, 1))" }}>{c.detail}</div>}</div></div>)}
        <div className="sec-t" style={{ marginTop: 20 }}>Summary from Atlas</div>
        <div className="ink2" style={{ fontSize: "calc(12.5px * var(--fs, 1))", lineHeight: 1.6 }}>{data?.summary ? <Rich text={data.summary} /> : "Atlas posts a summary when the squad wraps up."}</div>
        <div className="sec-t" style={{ marginTop: 20 }}>Preview</div>
        {preview ? <a href={previewUrl(squadId, preview.path)} target="_blank" rel="noreferrer" className="card" style={{ display: "block", overflow: "hidden" }}>
          <iframe src={previewUrl(squadId, preview.path)} sandbox="" style={{ width: "100%", height: 150, border: 0, pointerEvents: "none", background: "var(--card)" }} title="preview" />
          <div className="hint" style={{ padding: "6px 10px", borderTop: "1px solid var(--line)" }}>{preview.path} · open ↗</div></a>
          : <div className="card" style={{ height: 100, display: "grid", placeItems: "center", background: "var(--bg)" }}><span className="hint">No previewable file yet</span></div>}
        <div className="hint" style={{ marginTop: 12 }}>Agents never merge or deploy on their own. Those rules are set in Governance.</div>
      </div>
    </div>}
  </>;
}

function MdPreview({ url }: { url: string }) {
  const [t, setT] = useState<string | null>(null);
  useEffect(() => { fetch(url).then((r) => r.text()).then(setT).catch(() => setT("Couldn't load.")); }, [url]);
  return <div className="md-prev">{t === null ? "Loading…" : <Rich text={t} />}</div>;
}

function CommentBox({ c, onDone }: { c: Comment; onDone: () => void }) {
  const name = useNames();
  const { toast } = useStore();
  return <div className="rcom" style={{ opacity: c.status === "open" ? 1 : .6 }}>
    <div className="row" style={{ fontSize: "calc(12.5px * var(--fs, 1))" }}><Avatar id={c.author} size="xs" /><b>{name(c.author)}</b>
      <span className="muted">· {c.author === "you" ? "comment" : "automated review"} · line {c.line} · {since(c.ts)}</span>{c.status !== "open" && <span className="chip c-green">Resolved</span>}</div>
    <div style={{ fontSize: "calc(13px * var(--fs, 1))", margin: "6px 0 8px", lineHeight: 1.5 }}><Rich text={c.text} /></div>
    {c.status === "open" && <div className="row" style={{ gap: 6 }}>
      <button className="btn sm" onClick={async () => { try { const r = await post(`/api/comments/${c.id}/ask`); toast(`Asked ${name(r.agent)} to fix it`); } catch (e) { toast((e as Error).message); } }}>Ask the author to fix</button>
      <button className="btn sm" onClick={async () => { await post(`/api/comments/${c.id}/resolve`); onDone(); }}>Resolve</button></div>}
  </div>;
}

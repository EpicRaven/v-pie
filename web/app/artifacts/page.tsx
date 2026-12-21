"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ago, ApiLink, Avatar, Empty, Icon, Top, useNames } from "@/components/ui";
import { api, previewUrl } from "@/lib/api";
import { useSquad } from "@/lib/live";
import { useStore } from "@/lib/store";

type F = { path: string; bytes: number };
type Kind = "page" | "image" | "code" | "doc" | "data" | "other";
const KIND_LABEL: Record<Kind, string> = { page: "Pages", image: "Images", code: "Code", doc: "Docs", data: "Data", other: "Other" };
function kindOf(p: string): Kind {
  const x = p.split(".").pop()?.toLowerCase() ?? "";
  if (["html", "htm"].includes(x)) return "page";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "avif"].includes(x)) return "image";
  if (["md", "txt", "pdf", "rst", "adoc"].includes(x)) return "doc";
  if (["json", "csv", "tsv", "yaml", "yml", "xml", "toml", "sql", "db"].includes(x)) return "data";
  if (["js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "go", "rs", "rb", "java", "kt", "c", "h", "cpp", "cs", "php", "sh", "css", "scss", "vue", "svelte", "swift", "lua", "dart"].includes(x)) return "code";
  return "other";
}
const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export default function Artifacts() {
  const { squadId, squad: meta } = useStore();
  const { events } = useSquad(squadId);
  const name = useNames();
  const [files, setFiles] = useState<F[] | null>(null);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind | "all">("all");
  const [sel, setSel] = useState<string | null>(null);
  const writes = useMemo(() => {
    const m = new Map<string, { by: string; ts: number; n: number; shared: boolean }>();
    for (const e of events) {
      if (e.type === "file.written" && e.data?.path) { const c = m.get(e.data.path); m.set(e.data.path, { by: e.actor, ts: e.ts, n: (c?.n ?? 0) + 1, shared: c?.shared ?? false }); }
      if (e.type === "resource.shared" && e.data?.path) { const c = m.get(e.data.path); if (c) c.shared = true; }
    }
    return m;
  }, [events]);
  const lastWrite = events.filter((e) => e.type === "file.written").length;
  useEffect(() => {
    if (!squadId) return;
    api<F[]>(`/api/squads/${squadId}/files`).then(setFiles).catch(() => setFiles([]));
  }, [squadId, lastWrite]);

  const all = files ?? [];
  const counts = all.reduce<Record<string, number>>((m, f) => { const k = kindOf(f.path); m[k] = (m[k] ?? 0) + 1; return m; }, {});
  const shown = all.filter((f) => (kind === "all" || kindOf(f.path) === kind) && (!q || f.path.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (writes.get(b.path)?.ts ?? 0) - (writes.get(a.path)?.ts ?? 0) || a.path.localeCompare(b.path));
  const cur = sel && all.some((f) => f.path === sel) ? sel : shown[0]?.path ?? null;
  const total = all.reduce((s, f) => s + f.bytes, 0);

  if (!squadId) return <><Top title="Artifacts" /><div className="page"><div className="card"><Empty title="No task yet">Drop a task in the <Link className="tag" href="/">Squad Feed</Link>; everything the squad makes shows up here.</Empty></div></div></>;

  return <>
    <Top title="Artifacts" sub={<>Everything the squad made for <b>{meta?.title ?? "this task"}</b> · {all.length} file{all.length === 1 ? "" : "s"} · {size(total)}</>}>
      <input className="search" placeholder="Find a file…" value={q} onChange={(e) => setQ(e.target.value)} />
      {all.length > 0 && <ApiLink path={`/api/squads/${squadId}/artifacts.zip`} className="btn pri"><Icon name="download" size={13} />Download all (.zip)</ApiLink>}
    </Top>
    <div className="page">
      <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
        <button className={`mp-chip ${kind === "all" ? "on" : ""}`} onClick={() => setKind("all")}>All · {all.length}</button>
        {(Object.keys(KIND_LABEL) as Kind[]).filter((k) => counts[k]).map((k) => <button key={k} className={`mp-chip ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>{KIND_LABEL[k]} · {counts[k]}</button>)}
      </div>
      {files === null ? <div className="card pad"><Empty title="Loading files…" /></div>
        : !all.length ? <div className="card pad"><Empty title="Nothing yet">Files appear here as soon as an agent writes one.</Empty></div>
        : <div className="art">
          <div className="card art-list">
            {shown.map((f) => { const w = writes.get(f.path); const k = kindOf(f.path); return <button key={f.path} className={`art-row ${cur === f.path ? "on" : ""}`} onClick={() => setSel(f.path)}>
              <span className={`art-ic k-${k}`}>{k === "image" ? <img src={previewUrl(squadId, f.path)} alt="" /> : <Icon name={k === "page" ? "external" : k === "code" ? "terminal" : "file"} size={14} />}</span>
              <span className="art-nm"><b>{f.path.split("/").pop()}</b><small>{f.path.includes("/") ? f.path.slice(0, f.path.lastIndexOf("/")) + "/ · " : ""}{size(f.bytes)}{w ? ` · ${w.n > 1 ? `${w.n} edits · ` : ""}${ago(w.ts)}` : ""}</small></span>
              {w && <Avatar id={w.by} size="xs" />}
            </button>; })}
            {!shown.length && <div className="hint" style={{ padding: 14 }}>No files match.</div>}
          </div>
          {cur && <Preview squadId={squadId} path={cur} by={writes.get(cur)?.by} shared={!!writes.get(cur)?.shared} name={name} />}
        </div>}
    </div>
  </>;
}

function Preview({ squadId, path, by, shared, name }: { squadId: string; path: string; by?: string; shared: boolean; name: (id: string) => string }) {
  const k = kindOf(path), url = previewUrl(squadId, path);
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    setText(null);
    if (k === "image" || k === "page" || /\.(pdf|db|zip|gz|woff2?|ttf|mp4|mp3)$/i.test(path)) return;
    let live = true;
    fetch(url).then((r) => r.text()).then((t) => { if (live) setText(t.length > 200_000 ? t.slice(0, 200_000) + "\n… (truncated)" : t); }).catch(() => live && setText("Couldn't load this file."));
    return () => { live = false; };
  }, [url, k, path]);
  return <div className="card art-pv">
    <div className="art-pv-h">
      <div style={{ minWidth: 0 }}><b className="mono" style={{ fontSize: "calc(13px * var(--fs, 1))" }}>{path}</b>
        <div className="hint">{by ? <>Last written by {name(by)}</> : "In the workspace"}{shared ? " · shared with the squad" : ""}</div></div>
      <div className="row" style={{ gap: 6 }}>
        <button className="btn sm" onClick={() => navigator.clipboard?.writeText(path)}>Copy path</button>
        <a className="btn sm" href={url} download={path.split("/").pop()}><Icon name="download" size={12} />Download</a>
        <a className="btn sm pri" href={url} target="_blank" rel="noreferrer"><Icon name="external" size={12} />Open</a>
      </div>
    </div>
    <div className="art-pv-b">
      {k === "image" ? <div className="art-img"><img src={url} alt={path} /></div>
        : k === "page" ? <iframe className="art-frame" src={url} sandbox="allow-scripts allow-forms" title={path} />
        : text === null ? <div className="hint" style={{ padding: 16 }}>{/\.(pdf|db|zip|gz|woff2?|ttf|mp4|mp3)$/i.test(path) ? "No preview for this type. Open or download it." : "Loading…"}</div>
        : <pre className="art-code">{text}</pre>}
    </div>
  </div>;
}

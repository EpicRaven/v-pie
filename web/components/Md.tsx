"use client";
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/** Inline: `code`, **bold**, *italic* / _italic_, [links](https://…), bare URLs, @mentions, #refs. */
function inline(text: string, k = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*|(?<![\w])_[^_\s][^_\n]*_(?![\w]))|(\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))|(https?:\/\/[^\s)]+)|(@[A-Za-z][\w-]*)|(#[a-z][\w/.-]*[\w/])/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0], key = `${k}-${i++}`;
    if (m[1]) out.push(<code key={key}>{t.slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={key}>{inline(t.slice(2, -2), k + 1)}</strong>);
    else if (m[3]) out.push(<em key={key}>{inline(t.slice(1, -1), k + 1)}</em>);
    else if (m[4]) { const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(t)!; out.push(<a key={key} href={href} target="_blank" rel="noreferrer">{label}</a>); }
    else if (m[5]) out.push(<a key={key} href={t} target="_blank" rel="noreferrer">{t.replace(/^https?:\/\//, "")}</a>);
    else if (m[6]) out.push(<span key={key} className={`tag ${t.toLowerCase() === "@you" ? "you" : ""}`}>{t}</span>);
    else out.push(<span key={key} className="tag">{t}</span>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block = { t: "p" | "h" | "ul" | "ol" | "code" | "quote"; lines: string[]; lang?: string };

/** "Intro: - one - two - three" written on one line becomes a list. */
function unrun(line: string): string[] {
  const keep: string[] = [];
  const safe = line.replace(/`[^`]*`/g, (m) => `\u0000${keep.push(m) - 1}\u0000`);
  const parts = safe.split(/\s+[-•]\s+(?=\S)/);
  if (parts.length < 3) return [line];
  const back = (x: string) => x.replace(/\u0000(\d+)\u0000/g, (_, n) => keep[+n]);
  return [back(parts[0]), ...parts.slice(1).map((p) => `- ${back(p)}`)];
}

function blocks(src: string): Block[] {
  const out: Block[] = [];
  const lines = src.replace(/\r/g, "").split("\n").flatMap((l) => (/^\s*```/.test(l) ? [l] : unrun(l)));
  let cur: Block | null = null;
  const push = (b: Block) => { out.push(b); cur = b; };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fence = /^\s*```(\w*)/.exec(l);
    if (fence) {
      const body: string[] = []; i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) body.push(lines[i++]);
      push({ t: "code", lines: body, lang: fence[1] }); cur = null; continue;
    }
    if (!l.trim()) { cur = null; continue; }
    let m;
    if ((m = /^\s*#{1,6}\s+(.*)/.exec(l))) { push({ t: "h", lines: [m[1]] }); cur = null; continue; }
    if ((m = /^\s*[-*•]\s+(.*)/.exec(l))) { if ((cur as Block | null)?.t === "ul") cur!.lines.push(m[1]); else push({ t: "ul", lines: [m[1]] }); continue; }
    if ((m = /^\s*\d+[.)]\s+(.*)/.exec(l))) { if ((cur as Block | null)?.t === "ol") cur!.lines.push(m[1]); else push({ t: "ol", lines: [m[1]] }); continue; }
    if ((m = /^\s*>\s?(.*)/.exec(l))) { if ((cur as Block | null)?.t === "quote") cur!.lines.push(m[1]); else push({ t: "quote", lines: [m[1]] }); continue; }
    if ((cur as Block | null)?.t === "p") cur!.lines.push(l); else push({ t: "p", lines: [l] });
  }
  return out;
}

/** Light Markdown for agent messages. */
export function Md({ text }: { text: string }) {
  return <div className="md">{blocks(String(text ?? "")).map((b, i) => {
    if (b.t === "code") return <pre key={i} className="md-pre"><code>{b.lines.join("\n")}</code></pre>;
    if (b.t === "h") return <div key={i} className="md-h">{inline(b.lines[0])}</div>;
    if (b.t === "ul") return <ul key={i}>{b.lines.map((x, j) => <li key={j}>{inline(x)}</li>)}</ul>;
    if (b.t === "ol") return <ol key={i}>{b.lines.map((x, j) => <li key={j}>{inline(x)}</li>)}</ol>;
    if (b.t === "quote") return <blockquote key={i}>{b.lines.map((x, j) => <Fragment key={j}>{j > 0 && <br />}{inline(x)}</Fragment>)}</blockquote>;
    return <p key={i}>{b.lines.map((x, j) => <Fragment key={j}>{j > 0 && <br />}{inline(x)}</Fragment>)}</p>;
  })}</div>;
}

/** Long text folds to a few lines with "Show more". */
export function Fold({ children, max = 220 }: { children: ReactNode; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => { const el = ref.current; if (el) setLong(el.scrollHeight > max + 40); }, [children, max]);
  return <>
    <div ref={ref} className={`fold ${long && !open ? "folded" : ""}`} style={long && !open ? { maxHeight: max } : undefined}>{children}</div>
    {long && <button className="fold-btn" onClick={() => setOpen(!open)}>{open ? "Show less" : "Show more"}</button>}
  </>;
}

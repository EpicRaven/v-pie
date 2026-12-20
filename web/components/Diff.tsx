"use client";
import type { ReactNode } from "react";
import { hunks, type DL } from "@/lib/diff";

export function DiffView({ lines, onLine, after }: { lines: DL[]; onLine?: (n: number) => void; after?: (n: number) => ReactNode }) {
  return <div>{hunks(lines).map((l, i) => "fold" in l
    ? <div key={i} className="dfold">⋯ {l.fold} unchanged line{l.fold > 1 ? "s" : ""}</div>
    : <div key={i}>
        <div className={`dl ${l.t}`}><span className="n" onClick={() => l.b && onLine?.(l.b)}>{l.b ?? l.a}</span><span className="c">{l.text || " "}</span></div>
        {l.b !== undefined && after?.(l.b)}
      </div>)}</div>;
}

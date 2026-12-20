"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useEvents } from "@/lib/live";

const NAV: [string, string, string][] = [
  ["Workspace", "/", "Squad feed"], ["Workspace", "/inbox/", "Inbox"],
  ["Build", "/agents/", "Agents"], ["Operate", "/wallet/", "Wallet & cache"], ["Operate", "/settings/", "Models & keys"],
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [pending, setPending] = useState(0);
  const [mode, setMode] = useState<string>("…");
  const refresh = () => {
    api("/api/inbox?status=pending").then((x: any[]) => setPending(x.length)).catch(() => {});
    api("/api/health").then((h) => setMode(h.mode)).catch(() => setMode("offline"));
  };
  useEffect(refresh, []);
  useEvents((e) => { if (e.type.startsWith("inbox.")) refresh(); });
  let group = "";
  return <div className="app">
    <aside className="rail">
      <div className="logo"><i />V-Pie</div>
      {NAV.map(([g, href, label]) => {
        const head = g !== group ? <h6 key={g}>{(group = g)}</h6> : null;
        const on = href === "/" ? path === "/" : path?.startsWith(href.replace(/\/$/, ""));
        return <div key={href}>{head}<Link className={`nav ${on ? "on" : ""}`} href={href}>{label}
          {href === "/inbox/" && pending > 0 && <span className="b">{pending}</span>}</Link></div>;
      })}
      <Link href="/settings/" className="mode">
        <span className="dot" style={{ background: mode === "mock" ? "#F59E0B" : mode === "offline" ? "#DC2626" : "#16A34A" }} />
        {mode === "mock" ? "Mock mode · add a key" : mode === "offline" ? "Server offline" : "Live · using your key"}
      </Link>
    </aside>
    <main className="main">{children}</main>
  </div>;
}

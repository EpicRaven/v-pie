"use client";
import { AgentPanel } from "./AgentPanel";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import "@fontsource-variable/inter";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import { StoreProvider, useStore } from "@/lib/store";
import { Avatar, Icon, usd } from "./ui";
import { useApi, useTick } from "@/lib/live";
import { post } from "@/lib/api";
import { useNavTracker } from "@/lib/nav";
import { useFieldDrafts } from "@/lib/drafts";

const NAV: { group: string; items: { href: string; label: string; icon: string; badge?: "inbox" | "connections" | "review" }[] }[] = [
  { group: "Workspace", items: [
    { href: "/", label: "Squad Feed", icon: "feed" }, { href: "/chat/", label: "Squad Chat", icon: "chat" }, { href: "/build/", label: "Live Build", icon: "build" }, { href: "/artifacts/", label: "Artifacts", icon: "file" },
    { href: "/inbox/", label: "Inbox", icon: "inbox", badge: "inbox" }, { href: "/review/", label: "Review", icon: "review" },
  ] },
  { group: "Build", items: [
    { href: "/agents/", label: "Agents", icon: "agents" }, { href: "/skills/", label: "Skills", icon: "skills" },
    { href: "/memory/", label: "Memory & Knowledge", icon: "memory" }, { href: "/connections/", label: "Connections", icon: "connections", badge: "connections" },
    { href: "/automations/", label: "Automations", icon: "automations" }, { href: "/machines/", label: "Remote machines", icon: "machines" },
  ] },
  { group: "Operate", items: [
    { href: "/runs/", label: "Runs & Traces", icon: "runs" }, { href: "/evals/", label: "Evals", icon: "evals" },
    { href: "/wallet/", label: "Wallet & Cache", icon: "wallet" }, { href: "/governance/", label: "Governance", icon: "governance" },
    { href: "/settings/", label: "Models & Keys", icon: "keys" },
  ] },
];

function SquadSwitcher() {
  const { squads, squad, setSquadId, deleteSquad } = useStore();
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", h); return () => document.removeEventListener("mousedown", h);
  }, []);
  return <div className="wsw" ref={ref}>
    <button onClick={() => setOpen(!open)}><span className="d" /><span className="nm">{squad?.title ?? "No squad yet"}</span><span className="muted"><Icon name="chevron" size={14} /></span></button>
    {open && <div className="menu">
      <button onClick={() => { setSquadId(null); setOpen(false); router.push("/"); }}><Icon name="plus" size={14} /> New squad: drop a task</button>
      {squads.length > 0 && <div className="sep" />}
      {squads.map((s) => <button key={s.id} className="wsw-row" onClick={() => { setSquadId(s.id); setOpen(false); }}>
        <span className="d" style={{ width: 7, height: 7, borderRadius: 2, flex: "none", background: s.status === "done" ? "#16A34A" : "var(--acc)" }} />
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: s.id === squad?.id ? 650 : 500 }}>{s.title}</span>
        {s.pending ? <span className="badge hot">{s.pending}</span> : <span className="muted" style={{ fontSize: "calc(11px * var(--fs, 1))" }}>{s.status === "done" ? "done" : s.origin?.startsWith("automation") ? "auto" : ""}</span>}
        <span className="wsw-del" role="button" tabIndex={0} title="Delete this task" aria-label={`Delete ${s.title}`}
          onClick={(e) => { e.stopPropagation(); deleteSquad(s); }} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); deleteSquad(s); } }}><Icon name="trash" size={13} /></span>
      </button>)}
    </div>}
  </div>;
}

function Rail() {
  const path = usePathname();
  const { pendingInbox, pendingConnections, spent, budget, mode, squad, look } = useStore();
  const badges = { inbox: pendingInbox, connections: pendingConnections, review: 0 };
  const isOn = (href: string) => (href === "/" ? path === "/" : path.startsWith(href.replace(/\/$/, "")));
  return <aside className="rail">
    <Link href="/" className="logo"><span className="mark" />V-Pie</Link>
    <SquadSwitcher />
    {NAV.map((g) => <div key={g.group}>
      <h6>{g.group}</h6>
      {g.items.map((it) => {
        const n = it.badge ? badges[it.badge] : 0;
        return <Link key={it.href} href={it.href} className={`nav ${isOn(it.href) ? "on" : ""}`}>
          <span className="ic"><Icon name={it.icon} size={16} /></span>{it.label}
          {n > 0 && <span className="badge hot">{n}</span>}
          {it.href === "/" && squad?.pending ? null : null}
        </Link>;
      })}
    </div>)}
    <div style={{ height: 14, flex: "none" }} />
    <Link href="/profile/" className={`me ${path.startsWith("/profile") ? "on" : ""}`} title="Edit your profile, portraits and theme">
      <Avatar id="you" size="sm" />
      <div style={{ fontWeight: 600, fontSize: "calc(13px * var(--fs, 1))", minWidth: 0, flex: 1 }}><span className="me-name">{look.profile.name || "You"}</span>
        <small>{look.profile.title ? `${look.profile.title} · ` : ""}{usd(spent)} / ${budget} today</small></div>
      <span className="me-edit"><Icon name="edit" size={13} /></span>
    </Link>
    <Link href="/settings/" className="mode"><span className={`dot ${mode === "mock" ? "mock" : mode === "offline" ? "off" : ""}`} />
      {mode === "mock" ? "Demo mode · add a key for live models" : mode === "offline" ? "Server offline" : mode === "…" ? "Connecting…" : `Live · ${mode === "env" ? "key from environment" : "your API key"}`}</Link>
  </aside>;
}

type HoldInfo = { hold: { kind: "budget" | "credits" | "rate" | "network"; reason: string; since: number; until: number } | null; resetsAt: number };
/** Shown on every screen while all squads are paused for credits, the daily budget, or rate limits. */
function HoldBanner() {
  const { data, reload } = useApi<HoldInfo>("/api/hold", (e) => e.type.startsWith("hold.") || e.type === "model.call" || e.type === "agent.waiting");
  useTick(15000); // re-check so the countdown and auto-resume stay current
  useEffect(() => { const t = setInterval(reload, 20000); return () => clearInterval(t); }, [reload]);
  const h = data?.hold;
  if (!h) return null;
  const at = new Date(h.until);
  const when = h.kind === "budget" ? `Resumes at midnight when the budget resets (${at.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })})`
    : h.kind === "credits" ? `Checks again at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    : `Resumes ${Math.max(0, Math.round((h.until - Date.now()) / 1000)) < 90 ? `in ${Math.max(1, Math.round((h.until - Date.now()) / 1000))}s` : `at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}`;
  return <div className={`hold hold-${h.kind}`} role="status">
    <span className="hold-dot" />
    <div style={{ minWidth: 0 }}><b>{h.kind === "budget" ? "Squads paused · daily budget almost used" : h.kind === "credits" ? (/quota/i.test(h.reason) ? "Squads paused · model quota used up" : "Squads paused · out of credit") : h.kind === "network" ? "Squads waiting · can't reach the model provider" : "Squads waiting · rate limited"}</b>
      <span className="muted"> {h.reason} · {when}. Agents pick up from the exact step they stopped on.</span></div>
    <span style={{ flex: 1 }} />
    {h.kind === "budget" && <Link className="btn sm" href="/wallet/">Budget settings</Link>}
    {(h.kind === "rate" || h.kind === "credits") && <Link className="btn sm" href="/settings/">Switch model</Link>}
    <button className="btn sm" onClick={async () => { if (h.kind !== "budget" || confirm("Keep running past today's budget? The daily cap won't pause squads again until midnight.")) { await post("/api/hold/resume"); reload(); } }}>
      {h.kind === "budget" ? "Continue today anyway" : "Retry now"}</button>
  </div>;
}

function Keepers() { useNavTracker(); useFieldDrafts(); return null; }

export function Shell({ children }: { children: ReactNode }) {
  return <StoreProvider><Keepers /><div className="app"><Rail /><main className="main"><HoldBanner />{children}</main></div><AgentPanel /></StoreProvider>;
}

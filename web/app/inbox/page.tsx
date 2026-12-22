"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DiffView } from "@/components/Diff";
import { InboxActions } from "@/components/InboxActions";
import { ago, Avatar, Empty, Top, useNames, since } from "@/components/ui";
import { post, type InboxItem } from "@/lib/api";
import { diff } from "@/lib/diff";
import { useApi } from "@/lib/live";
import { ApproveAll } from "@/components/ApproveAll";
import { useStore } from "@/lib/store";

const KIND: Record<string, string> = { approval: "Approval", question: "Decision", connection: "Connection", budget: "Budget", mention: "Mention", skill: "Skill suggestion" };
const risk = (r: string) => <span className={`chip ${r === "high" ? "c-red" : r === "medium" ? "c-amber" : ""}`}>{r === "high" ? "High risk" : r === "medium" ? "Medium" : "Low"}</span>;
const CATEGORY: Record<string, string> = { network: "Network access", packages: "Install packages", database: "Write to databases", deploy: "Merge, push or deploy",
  delete: "Delete files", shell: "Run shell commands", write: "Write files", read: "Read files" };

export default function InboxPage() {
  const [tab, setTab] = useState<"pending" | "done">("pending");
  const { data } = useApi<InboxItem[]>("/api/inbox", (e) => e.type.startsWith("inbox."));
  const { setSquadId } = useStore();
  const name = useNames();
  const items = useMemo(() => (data ?? []).filter((i) => (tab === "pending" ? i.status === "pending" : i.status !== "pending")), [data, tab]);
  const pending = (data ?? []).filter((i) => i.status === "pending").length;
  const [sel, setSel] = useState<string | null>(null);
  const cur = items.find((i) => i.id === sel) ?? items[0];

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input,textarea") || !cur) return;
      const idx = items.indexOf(cur);
      if (e.key === "j") setSel(items[Math.min(items.length - 1, idx + 1)]?.id ?? null);
      if (e.key === "k") setSel(items[Math.max(0, idx - 1)]?.id ?? null);
      if (cur.status === "pending" && (cur.kind === "approval" || cur.kind === "budget")) {
        if (e.key === "a") post(`/api/inbox/${cur.id}/resolve`, { decision: "approved" });
        if (e.key === "d") post(`/api/inbox/${cur.id}/resolve`, { decision: "denied" });
      }
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [cur, items]);

  return <>
    <Top title="Inbox" sub="Everything waiting on a human · approvals, questions, connections">
      <span className="hint">Approve <span className="kbd">A</span> · Deny <span className="kbd">D</span> · Next <span className="kbd">J</span></span>
      <Link className="btn" href="/governance/">Approval rules</Link>
    </Top>
    <div style={{ padding: "12px 26px 0" }}><ApproveAll count={(data ?? []).filter((i) => i.kind === "approval" && i.status === "pending").length} high={(data ?? []).filter((i) => i.kind === "approval" && i.status === "pending" && i.risk === "high").length} /></div>
    <div className="md">
      <div className="list">
        <div className="tabs"><button className={tab === "pending" ? "on" : ""} onClick={() => setTab("pending")}>Needs you · {pending}</button>
          <button className={tab === "done" ? "on" : ""} onClick={() => setTab("done")}>Done</button></div>
        {items.map((i) => <div key={i.id} className={`li ${cur?.id === i.id ? "on" : ""}`} onClick={() => setSel(i.id)}>
          <Avatar id={i.kind === "approval" ? i.agent : i.kind === "budget" ? "ledger" : i.agent} size="sm" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <b>{i.kind === "approval" ? (i.detail.command ? `Run ${i.detail.command}` : `Write ${i.detail.path}`) : i.title}</b>
            <div className="s">{KIND[i.kind]} · {i.squadTitle ?? ""}</div>
            <div className="m">{i.kind === "approval" ? risk(i.risk) : <span className="chip">{KIND[i.kind]}</span>}{name(i.kind === "connection" ? i.detail.requestedBy ?? i.agent : i.agent)} · {ago(i.ts)}
              {i.status !== "pending" && <span>· {i.status}</span>}</div>
          </div>
        </div>)}
        {!items.length && <Empty title={tab === "pending" ? "Nothing needs you" : "Nothing here yet"}>{tab === "pending" ? "Agents tag you here when they need a decision, an approval or a connection." : ""}</Empty>}
      </div>
      <div className="detail">{cur ? <Detail item={cur} onOpen={() => setSquadId(cur.squadId)} /> : <Empty title="Inbox zero" />}</div>
    </div>
  </>;
}

function Detail({ item, onOpen }: { item: InboxItem; onOpen: () => void }) {
  const name = useNames();
  const d = item.detail ?? {};
  const who = item.kind === "connection" ? d.requestedBy ?? item.agent : item.agent;
  return <div style={{ maxWidth: 860 }}>
    <div className="row" style={{ alignItems: "flex-start" }}>
      <Avatar id={who} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "calc(16px * var(--fs, 1))", fontWeight: 650 }}>{item.kind === "approval" ? (d.command ? `Run ${d.command}${d.machine ? ` on ${d.machineLabel ?? d.machine}` : ""}` : `Write ${d.path}`) : item.title}</div>
        <div className="muted" style={{ fontSize: "calc(12.5px * var(--fs, 1))" }}>Requested by {name(who)}{item.kind === "approval" ? " via Hook" : item.kind === "connection" ? " via Plug" : ""} · {item.squadTitle} · {since(item.ts)}</div>
      </div>
      {item.kind === "approval" && risk(item.risk)}
    </div>
    {d.command && <div className="code" style={{ marginTop: 14 }}>{d.target && <span className="k">{d.target} </span>}<span className="k">$</span> {d.command}</div>}
    {(item.kind === "approval" || item.kind === "budget") && <div className="grid2" style={{ marginTop: 14 }}>
      <div className="card pad"><div className="sec-t">Why it's flagged</div>
        <ul style={{ paddingLeft: 16, fontSize: "calc(12.5px * var(--fs, 1))", lineHeight: 1.7 }}>
          {item.kind === "budget" ? <li>{d.reason}</li> : <>
            <li>{d.policyReason}</li>
            {d.category && CATEGORY[d.category] && <li>Governance → <b>{CATEGORY[d.category]}</b> is set to <b>Ask</b></li>}
            <li>Only {name(item.agent)}'s lane is paused while it waits</li></>}
        </ul></div>
      <div className="card pad"><div className="sec-t">What the agent said</div>
        <div style={{ fontSize: "calc(12.5px * var(--fs, 1))" }} className="ink2">{d.reason ? `“${d.reason}”` : item.kind === "budget" ? "Ledger paused this agent before its next model call." : "No reason given."}</div></div>
    </div>}
    {d.path && d.after !== undefined && <div className="card" style={{ marginTop: 14, overflow: "hidden" }}>
      <div className="sec-t" style={{ padding: "12px 14px 0" }}>Diff preview <span className="muted mono" style={{ fontWeight: 500 }}>{d.path}</span></div>
      <div className="mono" style={{ fontSize: "calc(12.5px * var(--fs, 1))", marginTop: 8 }}><DiffView lines={diff(d.before ?? "", d.after ?? "")} /></div></div>}
    {item.kind === "connection" && <div className="card pad" style={{ marginTop: 14 }}>
      <div className="ink2" style={{ fontSize: "calc(13px * var(--fs, 1))" }}><b>Why:</b> {d.reason} <br /><b>Capability:</b> {d.capability}</div></div>}
    {item.kind === "question" && <div className="card pad" style={{ marginTop: 14, fontSize: "calc(14px * var(--fs, 1))" }}>{item.title}</div>}
    <div className="card pad" style={{ marginTop: 14 }}><InboxActions item={item} full /></div>
    <div className="hint" style={{ marginTop: 10 }}>Only this agent's lane is paused while it waits. The rest of the squad keeps working. Decisions are recorded in the audit log.
      {" "}<Link href="/" className="tag" onClick={onOpen}>Open the squad →</Link></div>
  </div>;
}

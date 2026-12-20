"use client";
import { useEffect, useState } from "react";
import { InboxActions } from "@/components/InboxActions";
import { Avatar, Rich, ago, nameOf } from "@/components/ui";
import { api, type InboxItem } from "@/lib/api";
import { useEvents } from "@/lib/live";

export default function InboxPage() {
  const [items, setItems] = useState<InboxItem[]>([]);
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [sel, setSel] = useState<string | null>(null);
  const load = () => api(`/api/inbox${tab === "pending" ? "?status=pending" : ""}`).then(setItems);
  useEffect(() => { load(); }, [tab]);
  useEvents((e) => { if (e.type.startsWith("inbox.")) load(); });
  const cur = items.find((i) => i.id === sel) ?? items[0];
  return <>
    <div className="top"><h1>Inbox</h1><span className="sub">Everything waiting on you: approvals, questions, connections, budgets</span></div>
    <div className="inboxwrap">
      <div className="ilist">
        <div className="row" style={{ padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
          <button className={`btn sm ${tab === "pending" ? "soft" : ""}`} onClick={() => setTab("pending")}>Needs you</button>
          <button className={`btn sm ${tab === "all" ? "soft" : ""}`} onClick={() => setTab("all")}>All</button>
        </div>
        {items.length === 0 && <div className="empty">Nothing waiting on you.</div>}
        {items.map((i) => <div key={i.id} className={`ii ${cur?.id === i.id ? "on" : ""}`} onClick={() => setSel(i.id)}>
          <Avatar id={i.agent} size="sm" />
          <div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: 13 }}>{i.title}</b>
            <div className="sub" style={{ marginTop: 4 }}><span className={`chip ${i.risk === "high" ? "err" : i.risk === "medium" ? "warn" : ""}`}>{i.kind}</span> {nameOf(i.agent)} · {ago(i.ts)}</div></div>
        </div>)}
      </div>
      <div className="page">{cur ? <div className="card pad" style={{ maxWidth: 760 }}>
        <div className="row"><Avatar id={cur.agent} size="lg" /><div><div style={{ fontSize: 16, fontWeight: 650 }}>{cur.title}</div>
          <div className="sub">{nameOf(cur.agent)} · {cur.kind} · {cur.risk} risk · {ago(cur.ts)} ago</div></div></div>
        <div style={{ margin: "16px 0", display: "flex", flexDirection: "column", gap: 8 }}>
          {cur.detail.command && <div className="code">$ {cur.detail.command}</div>}
          {cur.detail.reason && <div><b>Why: </b><Rich text={String(cur.detail.reason)} /></div>}
          {cur.detail.policyReason && <div className="sub">Flagged because: {cur.detail.policyReason}</div>}
          {cur.detail.capability && <div className="sub">Needs to: {cur.detail.capability} · requested by {nameOf(cur.detail.requestedBy)}</div>}
          {cur.detail.text && <div><Rich text={String(cur.detail.text)} /></div>}
        </div>
        <InboxActions item={cur} onDone={load} />
        <div className="sub" style={{ marginTop: 14 }}>Only this agent waits. The rest of the squad keeps working.</div>
      </div> : <div className="empty">Select an item</div>}</div>
    </div>
  </>;
}

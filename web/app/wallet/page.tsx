"use client";
import { useEffect, useState } from "react";
import { Avatar, nameOf } from "@/components/ui";
import { api } from "@/lib/api";
import { useEvents } from "@/lib/live";

export default function WalletPage() {
  const [w, setW] = useState<any>(null);
  const load = () => api("/api/wallet").then(setW);
  useEffect(() => { load(); }, []);
  useEvents((e) => { if (e.type === "model.call") load(); });
  if (!w) return null;
  const $ = (n: number) => `$${n < 1 ? n.toFixed(4) : n.toFixed(2)}`;
  return <>
    <div className="top"><h1>Wallet & cache</h1><span className="sub">Every model call is metered by Ledger. Prompt caching keeps repeated context cheap.</span></div>
    <div className="page">
      <div className="grid4">
        <div className="card pad kpi"><span>Spent today</span><b>{$(w.spentToday)} <small className="muted" style={{ fontSize: 13 }}>/ ${w.dailyBudget}</small></b>
          <div className="bar" style={{ marginTop: 8 }}><i style={{ width: `${Math.min(100, (w.spentToday / w.dailyBudget) * 100)}%` }} /></div></div>
        <div className="card pad kpi"><span>Saved by caching</span><b style={{ color: "var(--ok)" }}>{$(w.savedToday)}</b><span className="sub">would have cost {$(w.wouldHaveCost)}</span></div>
        <div className="card pad kpi"><span>Cache hit rate</span><b>{Math.round(w.cacheHitRate * 100)}%</b><span className="sub">of input tokens read from cache</span></div>
        <div className="card pad kpi"><span>Model calls today</span><b>{w.calls}</b></div>
      </div>
      <div className="card"><table className="tbl"><thead><tr><th>Agent</th><th>Model</th><th>Calls</th><th>Cache hit</th><th>Output tokens</th><th>Cost</th></tr></thead>
        <tbody>{w.perAgent.length === 0 && <tr><td colSpan={6} className="empty">No model calls yet today.</td></tr>}
          {w.perAgent.map((r: any) => <tr key={r.agent + r.model}><td><div className="row"><Avatar id={r.agent} size="sm" />{nameOf(r.agent)}</div></td>
            <td className="mono">{r.model}</td><td>{r.calls}</td>
            <td><div className="row"><div className="bar" style={{ width: 80 }}><i style={{ width: `${r.hitRate * 100}%` }} /></div>{Math.round(r.hitRate * 100)}%</div></td>
            <td>{r.out.toLocaleString()}</td><td>{$(r.cost)}</td></tr>)}</tbody></table></div>
      <div className="card pad sub" style={{ lineHeight: 1.6 }}>Guardrails: per-task and daily budgets pause an agent and ask you in the Inbox · the loop detector stops an agent that repeats the same tool call 3 times · Hook caches command results while files are unchanged.</div>
    </div>
  </>;
}

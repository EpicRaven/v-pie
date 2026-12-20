"use client";
import { useState } from "react";
import { api, type InboxItem } from "@/lib/api";

/** The right controls for each kind of human-in-the-loop request. */
export function InboxActions({ item, onDone }: { item: InboxItem; onDone?: () => void }) {
  const [url, setUrl] = useState(""), [token, setToken] = useState(""), [answer, setAnswer] = useState(""), [err, setErr] = useState("");
  const send = async (decision: string, extra: Record<string, unknown> = {}) => {
    try { setErr(""); await api(`/api/inbox/${item.id}/resolve`, { method: "POST", body: { decision, ...extra } }); onDone?.(); }
    catch (e) { setErr((e as Error).message); }
  };
  if (item.status !== "pending") return <span className="chip">{item.status}{item.response ? ` · ${item.response}` : ""}</span>;
  if (item.kind === "connection") return <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
    <input className="input" placeholder="MCP server URL (https://…)" value={url} onChange={(e) => setUrl(e.target.value)} />
    <input className="input" placeholder="Access token (optional, stored encrypted)" type="password" value={token} onChange={(e) => setToken(e.target.value)} />
    <div className="row"><button className="btn primary" disabled={!/^https:\/\//.test(url)} onClick={() => send("approved", { data: { url, token } })}>Connect</button>
      <button className="btn" onClick={() => send("approved", { data: {} })}>Continue without tools</button>
      <span className="grow" /><button className="btn" onClick={() => send("denied", { response: "Not now" })}>Not now</button></div>
    {err && <span className="err-msg">{err}</span>}
  </div>;
  if (item.kind === "question") return <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
    {(item.detail.options ?? []).length > 0 && <div className="row">{item.detail.options.map((o: string) =>
      <button key={o} className="btn soft" onClick={() => send("answered", { response: o })}>{o}</button>)}</div>}
    <div className="row"><input className="input" placeholder="Type an answer…" value={answer} onChange={(e) => setAnswer(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && answer && send("answered", { response: answer })} />
      <button className="btn primary" disabled={!answer} onClick={() => send("answered", { response: answer })}>Send</button></div>
  </div>;
  if (item.kind === "mention") return <button className="btn sm" onClick={() => send("dismissed")}>Mark read</button>;
  return <div className="row">
    <button className="btn primary" onClick={() => send("approved")}>{item.kind === "budget" ? "Raise budget & continue" : "Approve"}</button>
    <span className="grow" /><button className="btn" onClick={() => send("denied", { response: "Denied by user" })}>{item.kind === "budget" ? "Stop agent" : "Deny"}</button>
    {err && <span className="err-msg">{err}</span>}
  </div>;
}

"use client";
import { useEffect, useRef, useState } from "react";
import { api, post } from "@/lib/api";
import { Modal, num, ServiceTile } from "./ui";

export type McpServer = {
  id: string; name: string; description: string; version: string; website: string; repo: string;
  remote: { type: string; url: string; secrets: string[] } | null;
  packages: { registry: string; id: string; transport: string; secrets: string[] }[];
  stars: number; pulls: number; tags: string[]; sources: string[]; updatedAt: string; listingUrl: string | null; connName: string; connected: boolean;
};
export const SOURCE_LABEL: Record<string, string> = { R: "MCP Registry", C: "Claude Marketplaces", D: "Docker", M: "mcpservers.org", G: "GitHub MCP Registry", S: "mcp.so" };

type Start = { mode: "oauth"; authorizeUrl: string } | { mode: "token"; tokenUrl: string | null; reason: string } | { mode: "open"; reason: string };
type Phase = { s: "idle" } | { s: "checking" } | { s: "browser"; url: string } | { s: "token"; tokenUrl: string | null; reason: string } | { s: "done" } | { s: "error"; msg: string };

/** Connect one remote MCP server: OAuth in the browser when it supports it, else a token from its settings page. */
export function useConnect(name: string, url: string, website?: string, onConnected?: () => void) {
  const [phase, setPhase] = useState<Phase>({ s: "idle" });
  const timer = useRef<any>(null);
  useEffect(() => () => clearInterval(timer.current), []);
  const waitFor = () => {
    clearInterval(timer.current);
    const t0 = Date.now();
    timer.current = setInterval(async () => {
      const list = await api<{ name: string; status: string }[]>("/api/connections").catch(() => []);
      if (list.some((c) => c.name === name && c.status === "connected")) { clearInterval(timer.current); setPhase({ s: "done" }); onConnected?.(); }
      else if (Date.now() - t0 > 10 * 60_000) { clearInterval(timer.current); setPhase({ s: "error", msg: "Sign-in timed out. Try again." }); }
    }, 1500);
  };
  const start = async () => {
    setPhase({ s: "checking" });
    try {
      const r = await post<Start>("/api/connections/oauth/start", { name, url, website });
      if (r.mode === "oauth") { window.open(r.authorizeUrl, "_blank", "noopener"); setPhase({ s: "browser", url: r.authorizeUrl }); waitFor(); }
      else if (r.mode === "token") setPhase({ s: "token", tokenUrl: r.tokenUrl, reason: r.reason });
      else { setPhase({ s: "done" }); onConnected?.(); }
    } catch (e) { setPhase({ s: "error", msg: (e as Error).message }); }
  };
  const saveToken = async (token: string) => {
    try { await post("/api/connections", { name, url, token }); setPhase({ s: "done" }); onConnected?.(); }
    catch (e) { setPhase({ s: "error", msg: (e as Error).message }); }
  };
  return { phase, start, saveToken, reset: () => setPhase({ s: "idle" }) };
}

/** What the user sees while connecting: the steps, the browser hand-off, or the token form. */
export function ConnectSteps({ c, label, onCancel }: { c: ReturnType<typeof useConnect>; label: string; onCancel?: () => void }) {
  const [token, setToken] = useState("");
  const p = c.phase;
  if (p.s === "idle") return <button className="btn pri" onClick={c.start}>Connect {label}</button>;
  if (p.s === "checking") return <div className="conn-step"><span className="spin" /> Checking how {label} signs in…</div>;
  if (p.s === "browser") return <div className="conn-step col" style={{ alignItems: "stretch", gap: 8 }}>
    <div className="row" style={{ gap: 8 }}><span className="spin" /><b>Approve V-Pie in the window that opened</b></div>
    <div className="hint">{label}'s own page asks you to sign in and allow access. V-Pie never sees your password. This updates on its own when you're done.</div>
    <div className="row" style={{ gap: 8 }}><a className="btn sm" href={p.url} target="_blank" rel="noreferrer">Open the sign-in page again</a>
      {onCancel && <button className="btn sm ghost" onClick={() => { c.reset(); onCancel(); }}>Cancel</button>}</div>
  </div>;
  if (p.s === "token") return <form className="conn-step col" style={{ alignItems: "stretch", gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (token.trim()) c.saveToken(token.trim()); }}>
    <div className="hint">{p.reason}</div>
    {p.tokenUrl && <a className="btn sm" style={{ alignSelf: "flex-start" }} href={p.tokenUrl} target="_blank" rel="noreferrer">Create a token on {label} ↗</a>}
    <div className="row" style={{ gap: 8 }}><input className="in" style={{ flex: 1 }} type="password" autoFocus placeholder="Paste the token · stored encrypted, never shown to agents" value={token} onChange={(e) => setToken(e.target.value)} />
      <button className="btn pri" disabled={!token.trim()}>Save</button></div>
  </form>;
  if (p.s === "done") return <div className="conn-step ok">✓ {label} is connected</div>;
  return <div className="conn-step col" style={{ alignItems: "stretch", gap: 8 }}><div className="err-box">{p.msg}</div><button className="btn sm" style={{ alignSelf: "flex-start" }} onClick={c.start}>Try again</button></div>;
}

export function ConnectModal({ server, onClose, onDone }: { server: McpServer; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(server.connName);
  const c = useConnect(name, server.remote?.url ?? "", server.website, onDone);
  const local = !server.remote;
  const cmd = (p: McpServer["packages"][number]) => p.registry === "npm" ? `npx -y ${p.id}` : p.registry === "pypi" ? `uvx ${p.id}` : p.registry === "oci" ? `docker run -i --rm ${p.id.replace(/^docker\.io\//, "")}` : p.id;
  return <Modal title={<span className="row" style={{ gap: 10 }}><ServiceTile name={server.connName} /> {server.name}</span>} onClose={onClose}
    foot={<><span className="hint" style={{ flex: 1 }}>{server.sources.map((s) => SOURCE_LABEL[s]).join(" · ")}</span>
      {server.website && <a className="btn" href={server.website} target="_blank" rel="noreferrer">Website</a>}<button className="btn" onClick={onClose}>Close</button></>}>
    <div style={{ fontSize: "calc(13.5px * var(--fs, 1))", lineHeight: 1.55 }}>{server.description}</div>
    <div className="row" style={{ gap: 6, margin: "10px 0 14px", flexWrap: "wrap" }}>
      {server.stars > 0 && <span className="chip">★ {num(server.stars)}</span>}{server.pulls > 0 && <span className="chip">↓ {num(server.pulls)} pulls</span>}
      {server.version && <span className="chip">v{server.version}</span>}<span className={`chip ${local ? "c-amber" : "c-green"}`}>{local ? "Runs on your computer" : "Remote server"}</span>
    </div>
    {local ? <>
      <div className="hint" style={{ marginBottom: 8 }}>This one is a local program, not a hosted server. V-Pie agents connect to remote (https) MCP servers, so run it behind a gateway that serves it over https, then add that URL here. To run it:</div>
      {server.packages.map((p) => <div key={p.id} className="code" style={{ fontSize: "calc(12px * var(--fs, 1))", marginBottom: 6 }}>{cmd(p)}{p.secrets.length ? `\n# needs: ${p.secrets.join(", ")}` : ""}</div>)}
    </> : <>
      <div className="field"><label className="lb">Server</label><div className="mono" style={{ fontSize: "calc(12px * var(--fs, 1))", wordBreak: "break-all" }}>{server.remote!.url}</div></div>
      <div className="field"><label className="lb">Name in V-Pie <span className="muted">(what agents ask for)</span></label>
        <input className="in" value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 40))} disabled={c.phase.s !== "idle"} /></div>
      {server.remote!.secrets.length > 0 && <div className="hint" style={{ marginBottom: 8 }}>It expects: {server.remote!.secrets.join(", ")}.</div>}
      <ConnectSteps c={c} label={server.name} />
      <div className="hint" style={{ marginTop: 12 }}>Tokens are stored encrypted on this computer and sent only to this server when an agent uses it. Agents see its tools, never the token.</div>
    </>}
  </Modal>;
}

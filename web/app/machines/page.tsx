"use client";
import { useState } from "react";
import { Empty, Icon, Modal, Toggle, Top, since } from "@/components/ui";
import { del, patch, post } from "@/lib/api";
import { useApi } from "@/lib/live";
import { useStore } from "@/lib/store";

type Mode = "ask" | "safe" | "auto";
export type Machine = { id: string; label: string; host: string; port: number; user: string; auth: "agent" | "key" | "password" | "local";
  hostKey: string | null; mode: Mode; everywhere: boolean; publicKey?: string | null; lastSeen: number | null; lastError: string | null; os: string | null; hasSecret: boolean };
type Probe = { fingerprint: string; trusted: boolean; os: string | null; error?: string };

const MODES: [Mode, string, string][] = [
  ["ask", "Ask every time", "Every command waits for you in the Inbox."],
  ["safe", "Read-only on its own", "ls, cat, grep, git status… run; anything else asks."],
  ["auto", "Auto", "Runs commands itself; high-risk ones (deploys, databases, git history) still ask."],
];

function copy(text: string, toast: (m: string) => void) { navigator.clipboard?.writeText(text).then(() => toast("Copied"), () => toast("Couldn't copy")); }

/** Connect → check host key → trust. Shared by the add flow and "Check connection". */
function TrustStep({ m, onDone }: { m: Machine; onDone: () => void }) {
  const { toast } = useStore();
  const [probe, setProbe] = useState<Probe | null>(null); const [busy, setBusy] = useState(false);
  const check = async () => { setBusy(true); try { const p = await post<Probe>(`/api/machines/${m.id}/probe`); setProbe(p); if (p.trusted) { toast(`${m.label} is reachable`); onDone(); } } finally { setBusy(false); } };
  const trust = async () => { setBusy(true); try { const p = await post<Probe>(`/api/machines/${m.id}/trust`, { fingerprint: probe!.fingerprint }); setProbe(p); if (p.trusted && !p.error) { toast(`${m.label} is trusted`); onDone(); } } finally { setBusy(false); } };
  return <div className="col" style={{ gap: 10 }}>
    {m.publicKey && <div className="mstep">
      <b>1 · Let V-Pie's key in</b>
      <div className="hint">On {m.host}, as <span className="mono">{m.user}</span>, run this once. It adds V-Pie's public key to <span className="mono">~/.ssh/authorized_keys</span>. The private key never leaves V-Pie and is stored encrypted.</div>
      <div className="code" style={{ fontSize: "calc(11.5px * var(--fs, 1))", wordBreak: "break-all", whiteSpace: "pre-wrap" }}>{`mkdir -p ~/.ssh && echo '${m.publicKey}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`}</div>
      <div><button className="btn sm" onClick={() => copy(`mkdir -p ~/.ssh && echo '${m.publicKey}' >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys`, toast)}>Copy command</button></div>
    </div>}
    <div className="mstep">
      <b>{m.publicKey ? "2 · " : ""}Check the connection</b>
      {!probe && <div className="hint">V-Pie connects to {m.user}@{m.host}:{m.port} and shows the machine's host key. Nothing runs until you trust it.</div>}
      {probe?.error && <div className="err-box">{probe.error}</div>}
      {probe?.fingerprint && !probe.trusted && <>
        <div className="hint">The machine presented this host key. To confirm it's really your machine, run <span className="mono">ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</span> on it and compare.</div>
        <div className="code mono" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>{probe.fingerprint}</div>
        <div className="row" style={{ gap: 6 }}><button className="btn pri sm" disabled={busy} onClick={trust}>It matches, trust it</button><button className="btn sm ghost" onClick={() => setProbe(null)}>Not now</button></div>
      </>}
      {probe?.trusted && <div className="hint"><span style={{ color: "var(--green)" }}>✓</span> Connected{probe.os ? ` · ${probe.os}` : ""}</div>}
      {(!probe || probe.error) && <div><button className="btn sm" disabled={busy} onClick={check}>{busy ? <><span className="spin" /> Connecting…</> : probe?.error ? "Try again" : "Check connection"}</button></div>}
    </div>
  </div>;
}

function AddMachine({ onClose, onSaved, existing }: { onClose: () => void; onSaved: () => void; existing?: Machine }) {
  const [f, setF] = useState({ id: existing?.id ?? "", label: existing?.label ?? "", host: existing?.host ?? "", port: existing?.port ?? 22, user: existing?.user ?? "",
    auth: (existing?.auth ?? "key") as Machine["auth"], keyHow: "generate" as "generate" | "paste", privateKey: "", passphrase: "", password: "" });
  const [saved, setSaved] = useState<Machine | null>(null); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const save = async () => {
    setErr(""); setBusy(true);
    try {
      const m = await post<Machine>("/api/machines", { id: f.id, label: f.label, host: f.host.trim(), port: Number(f.port), user: f.user.trim(), auth: f.auth,
        ...(f.auth === "key" && f.keyHow === "generate" && !(existing?.auth === "key" && existing.hasSecret) ? { generateKey: true } : {}),
        ...(f.auth === "key" && f.keyHow === "paste" ? { privateKey: f.privateKey, passphrase: f.passphrase } : {}),
        ...(f.auth === "password" ? { password: f.password } : {}) });
      setSaved(m); onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return <Modal title={saved ? `Connect ${saved.label}` : existing ? `Edit ${existing.label}` : "Add a machine"} onClose={onClose} wide
    foot={saved ? <button className="btn" onClick={onClose}>Done</button> : <><button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn pri" disabled={busy || !f.id || !f.host || !f.user} onClick={save}>{busy ? "Saving…" : "Save & continue"}</button></>}>
    {saved ? <TrustStep m={saved} onDone={onSaved} /> : <div className="col" style={{ gap: 2 }}>
      <div className="row" style={{ gap: 10 }}>
        <div className="field" style={{ flex: 1 }}><label className="lb">Name <span className="muted">(agents use this id)</span></label>
          <input className="in mono" disabled={!!existing} placeholder="home-pc" value={f.id} onChange={(e) => set({ id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} /></div>
        <div className="field" style={{ flex: 1 }}><label className="lb">Label</label><input className="in" placeholder="My desktop" value={f.label} onChange={(e) => set({ label: e.target.value })} /></div>
      </div>
      <div className="row" style={{ gap: 10 }}>
        <div className="field" style={{ flex: 3 }}><label className="lb">Host</label><input className="in mono" placeholder="192.168.1.20 or my-pc.tailnet.ts.net" value={f.host} onChange={(e) => set({ host: e.target.value })} /></div>
        <div className="field" style={{ flex: 1 }}><label className="lb">Port</label><input className="in mono" type="number" value={f.port} onChange={(e) => set({ port: Number(e.target.value) })} /></div>
        <div className="field" style={{ flex: 2 }}><label className="lb">User</label><input className="in mono" placeholder="you" value={f.user} onChange={(e) => set({ user: e.target.value })} /></div>
      </div>
      <div className="field"><label className="lb">Sign in with</label>
        <div className="modes">{([["key", "SSH key", "Recommended"], ["password", "Password", "Stored encrypted"], ["agent", "SSH agent", "Uses keys already loaded on this computer"]] as const).map(([v, t, h]) =>
          <button type="button" key={v} className={`mode-opt ${f.auth === v ? "on" : ""}`} onClick={() => set({ auth: v })}><span className="mode-radio" /><span><b>{t}</b><span className="hint" style={{ display: "block" }}>{h}</span></span></button>)}</div></div>
      {f.auth === "key" && <div className="field">
        <div className="seg" style={{ marginBottom: 8 }}><button type="button" className={f.keyHow === "generate" ? "on" : ""} onClick={() => set({ keyHow: "generate" })}>Generate a key for V-Pie</button>
          <button type="button" className={f.keyHow === "paste" ? "on" : ""} onClick={() => set({ keyHow: "paste" })}>Paste a private key</button></div>
        {f.keyHow === "generate" ? <div className="hint">V-Pie creates its own ed25519 key. You'll add one line to the machine next.{existing?.auth === "key" && existing.hasSecret ? " The current key is kept." : ""}</div>
          : <><textarea className="ta mono" rows={5} style={{ fontSize: "calc(11.5px * var(--fs, 1))" }} placeholder="-----BEGIN OPENSSH PRIVATE KEY-----" value={f.privateKey} onChange={(e) => set({ privateKey: e.target.value })} />
            <input className="in" type="password" style={{ marginTop: 6 }} placeholder="Passphrase (if the key has one)" value={f.passphrase} onChange={(e) => set({ passphrase: e.target.value })} /></>}
      </div>}
      {f.auth === "password" && <div className="field"><input className="in" type="password" placeholder={existing?.hasSecret ? "Leave empty to keep the saved password" : "Password"} value={f.password} onChange={(e) => set({ password: e.target.value })} /></div>}
      {err && <div className="err-box">{err}</div>}
    </div>}
  </Modal>;
}

export default function MachinesPage() {
  const { toast } = useStore();
  const { data, reload } = useApi<Machine[]>("/api/machines", (e) => e.type.startsWith("machine."));
  const [adding, setAdding] = useState<Machine | true | null>(null);
  const [checking, setChecking] = useState<Machine | null>(null);
  const hasLocal = data?.some((m) => m.auth === "local");
  const addLocal = async () => {
    try { const m = await post<Machine>("/api/machines", { id: "this-computer", auth: "local", mode: "ask" }); await post(`/api/machines/${m.id}/probe`); reload();
      toast(`Connected ${m.label}. Every command asks you first; change that with the mode buttons.`); }
    catch (e) { toast((e as Error).message); }
  };
  return <>
    <Top title="Remote machines" sub="Your own computer, plus servers your agents can reach over SSH">
      {!hasLocal && <button className="btn" onClick={addLocal}><Icon name="terminal" size={13} />Use this computer</button>}
      <button className="btn pri" onClick={() => setAdding(true)}>+ Add a machine</button>
    </Top>
    <div className="page"><div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 340px", gap: 20, alignItems: "start", maxWidth: 1240 }}>
      <div className="col">
        {data && !hasLocal && <div className="card pad local-cta">
          <div className="local-ic"><Icon name="terminal" size={20} /></div>
          <div style={{ flex: 1, minWidth: 0 }}><b>Connect the computer you're on</b>
            <div className="hint">Let agents run commands on this computer directly: no SSH server, keys or ports. Every command asks you first, and Governance rules still apply.</div></div>
          <button className="btn pri" onClick={addLocal}>Use this computer</button>
        </div>}
        {data?.map((m) => <div key={m.id} className="card pad mcard">
          <div className="row" style={{ gap: 10 }}>
            <span className={`dot ${m.hostKey && !m.lastError ? "" : m.lastError ? "bad" : "off"}`} style={m.lastError ? { background: "var(--red)" } : undefined} />
            <b style={{ fontSize: "calc(14.5px * var(--fs, 1))" }}>{m.label}</b><span className="mono muted" style={{ fontSize: "calc(12px * var(--fs, 1))" }}>{m.auth === "local" ? `${m.user} · runs directly, no SSH` : `${m.user}@${m.host}${m.port !== 22 ? `:${m.port}` : ""}`}</span>
            <span className="chip" style={{ marginLeft: "auto" }}>{m.id}</span>
          </div>
          <div className="hint">{!m.hostKey ? "Not trusted yet: check the connection and confirm its host key." : m.lastError ? `Last attempt failed: ${m.lastError}` : `${m.os ?? "Connected"}${m.lastSeen ? ` · seen ${since(m.lastSeen)}` : ""}`}
            {" · "}{m.auth === "local" ? "this computer" : m.auth === "key" ? "SSH key" : m.auth === "password" ? "password" : "SSH agent"}{m.hostKey && m.auth !== "local" && <> · <span className="mono">{m.hostKey.slice(0, 22)}…</span></>}</div>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <div className="seg">{MODES.map(([v, t, h]) => <button key={v} title={h} className={m.mode === v ? `on ${v === "ask" ? "ask" : ""}` : ""} onClick={async () => { await patch(`/api/machines/${m.id}`, { mode: v }); reload(); }}>{t}</button>)}</div>
            <span className="row" style={{ gap: 7, fontSize: "calc(12.5px * var(--fs, 1))" }} title="Off: only automations you pick can use it"><Toggle on={m.everywhere} label="Any squad" onChange={async (v) => { await patch(`/api/machines/${m.id}`, { everywhere: v }); reload(); toast(v ? `Every squad can now ask to use ${m.label}` : `Only automations you pick can use ${m.label}`); }} />Any squad</span>
            <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
              {m.auth === "local" ? <button className="btn sm" onClick={async () => { const p = await post<Probe>(`/api/machines/${m.id}/probe`); reload(); toast(p.error ? `Problem: ${p.error}` : `Working · ${p.os ?? ""}`); }}>Check</button>
                : <button className="btn sm" onClick={() => setChecking(m)}>{m.hostKey ? "Check connection" : "Connect"}</button>}
              {m.auth !== "local" && <button className="btn sm ghost" onClick={() => setAdding(m)}>Edit</button>}
              <button className="btn sm ghost danger" onClick={async () => { if (confirm(`Remove ${m.label}? Its stored key or password is deleted.`)) { await del(`/api/machines/${m.id}`); reload(); } }}>Remove</button>
            </span>
          </div>
        </div>)}
        {data && !data.length && <div className="card"><Empty title="No machines yet">Add your computer, a server or a Raspberry Pi. Then pick it in an automation, and the squad can run commands there, with your approval.</Empty></div>}
      </div>
      <div className="col">
        <div className="card pad">
          <b>How it stays safe</b>
          <ul className="hint" style={{ margin: "8px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
            <li>Keys and passwords are encrypted on this device and never shown again.</li>
            <li>The host key is pinned. If the machine's key changes, V-Pie refuses to connect.</li>
            <li>Squads only reach machines you pick for an automation, or ones marked “Any squad”.</li>
            <li>Every command follows Governance plus the machine's mode. Deleting / or rebooting is always blocked.</li>
            <li>Each command is logged in Governance.</li>
          </ul>
        </div>
        <div className="card pad">
          <b>Reaching your computer</b>
          <ul className="hint" style={{ margin: "8px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
            <li>It needs an SSH server: on Ubuntu/Debian, <span className="mono">sudo apt install openssh-server</span>. On macOS, turn on Remote Login. On Windows, add the OpenSSH Server feature.</li>
            <li>Same network: use its local IP (<span className="mono">hostname -I</span>).</li>
            <li>From anywhere: install <b>Tailscale</b> on both and use the machine's Tailscale name or 100.x address. No port forwarding needed.</li>
            <li>The computer running V-Pie itself: use <b>Use this computer</b> above. No SSH needed.</li>
          </ul>
        </div>
      </div>
    </div></div>
    {adding && <AddMachine existing={adding === true ? undefined : adding} onClose={() => setAdding(null)} onSaved={reload} />}
    {checking && <Modal title={`Connect ${checking.label}`} onClose={() => setChecking(null)} wide foot={<button className="btn" onClick={() => setChecking(null)}>Close</button>}>
      <TrustStep m={checking} onDone={reload} /></Modal>}
  </>;
}

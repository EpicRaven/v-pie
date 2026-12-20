"use client";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/ui";
import { api, type Agent } from "@/lib/api";

const DEFAULT_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [models, setModels] = useState<string[]>(DEFAULT_MODELS);
  const [form, setForm] = useState({ name: "", role: "", prompt: "", model: "claude-sonnet-5-5" });
  const [err, setErr] = useState("");
  const load = () => api<Agent[]>("/api/agents").then(setAgents);
  useEffect(() => {
    load();
    api<any[]>("/api/models").then((m) => m.length && setModels(m.map((x) => x.id))).catch(() => {});
  }, []);
  const patch = async (id: string, body: Partial<Agent>) => { await api(`/api/agents/${id}`, { method: "PATCH", body }); load(); };
  const create = async () => {
    try { setErr(""); await api("/api/agents", { method: "POST", body: form }); setForm({ name: "", role: "", prompt: "", model: form.model }); load(); }
    catch (e) { setErr((e as Error).message); }
  };
  return <>
    <div className="top"><h1>Agents</h1><span className="sub">The default squad plus your own. Pick each agent's model; fetch models in Models & keys.</span></div>
    <div className="page">
      <div className="grid3">{agents.map((a) => <div key={a.id} className="card pad" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="row"><Avatar id={a.id} size="lg" /><div style={{ flex: 1 }}><b style={{ fontSize: 14 }}>{a.name}</b><div className="sub">{a.role}</div></div>
          <span className="chip">{a.kind === "system" ? "system" : a.builtin ? "built-in" : "custom"}</span></div>
        <div className="sub" style={{ lineHeight: 1.5, minHeight: 54 }}>{a.prompt.slice(0, 150)}{a.prompt.length > 150 ? "…" : ""}</div>
        {a.kind === "llm" ? <div className="row">
          <select className="input" value={a.model} onChange={(e) => patch(a.id, { model: e.target.value })}>
            {[...new Set([a.model, ...models])].map((m) => <option key={m}>{m}</option>)}</select>
          <select className="input" style={{ width: 110 }} value={a.effort} onChange={(e) => patch(a.id, { effort: e.target.value })}>
            {["low", "medium", "high", "xhigh", "max"].map((x) => <option key={x}>{x}</option>)}</select>
        </div> : <div className="sub">Deterministic service: no model calls, no cost.</div>}
      </div>)}</div>
      <div className="card pad" style={{ maxWidth: 760 }}>
        <div className="sec">Create an agent</div>
        <div className="row" style={{ marginBottom: 10 }}>
          <div style={{ flex: 1 }}><label className="l">Name</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Muse" /></div>
          <div style={{ flex: 1 }}><label className="l">Role</label><input className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} placeholder="Brand & copy" /></div>
          <div style={{ flex: 1 }}><label className="l">Model</label><select className="input" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })}>{models.map((m) => <option key={m}>{m}</option>)}</select></div>
        </div>
        <label className="l">What is this agent for? (becomes its system prompt)</label>
        <textarea className="input" rows={4} value={form.prompt} onChange={(e) => setForm({ ...form, prompt: e.target.value })}
          placeholder="Writes landing page copy in our brand voice. Tags @Pixel when copy is ready and asks @You before publishing." />
        <div className="row" style={{ marginTop: 10 }}><button className="btn primary" disabled={!form.name || !form.role || !form.prompt} onClick={create}>Create agent</button>{err && <span className="err-msg">{err}</span>}</div>
      </div>
    </div>
  </>;
}

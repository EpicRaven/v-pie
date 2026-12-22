"use client";
import { BackButton } from "@/lib/nav";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "@/lib/store";
import { defaultTraits, normalize, Portrait, type Traits } from "@/lib/pfp";

/** Solid, muted colour per agent (no black). Custom agents get a stable colour from their id. */
const COLORS: Record<string, string> = {
  atlas: "#4F46E5", pixel: "#BE185D", forge: "#C2410C", sentinel: "#15803D", scribe: "#A16207",
  hook: "#0E7490", plug: "#1D4ED8", ledger: "#6D28D9", automation: "#475569", evals: "#475569",
};
const PALETTE = ["#0F766E", "#9333EA", "#B91C1C", "#0369A1", "#4D7C0F", "#C026D3", "#A21CAF", "#0891B2"];
export function colorOf(id: string) {
  if (COLORS[id]) return COLORS[id];
  let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
const FIXED: Record<string, string> = { you: "You", automation: "Automation", evals: "Evals" };

export function useNames() {
  const { agentMap, look } = useStore();
  return (id: string) => (id === "you" ? look.profile.name || "You" : FIXED[id]) ?? agentMap[id]?.name ?? (id ? id.charAt(0).toUpperCase() + id.slice(1) : "?");
}

/** The portrait for an id: what you chose, else a stable default. "you" and non-agents keep a plain tile until customised. */
export function useTraits() {
  const { look, agentMap } = useStore();
  return (id: string): Traits | null => {
    const saved = look.avatars[id];
    if (!saved && (id === "you" || !agentMap[id])) return null;
    const base = defaultTraits(id, colorOf(id));
    return saved ? normalize(saved as Partial<Traits>, base) : base;
  };
}

export function Avatar({ id, size = "", live, wait }: { id: string; size?: "" | "sm" | "xs" | "lg"; live?: boolean; wait?: boolean }) {
  const name = useNames()(id);
  const traits = useTraits()(id);
  if (traits) return <div className={`av has-pfp ${size} ${live ? "busy" : ""}`} title={name} data-agent={id}>
    <Portrait traits={traits} initial={name.charAt(0).toUpperCase()} title={name} />{(live || wait) && <span className={`on ${wait ? "wait" : ""}`} />}</div>;
  return <div className={`av ${size} ${id === "you" ? "you" : ""} ${live ? "busy" : ""}`} style={id === "you" ? undefined : { background: colorOf(id) }} title={name} data-agent={id}>
    {name.charAt(0).toUpperCase()}{(live || wait) && <span className={`on ${wait ? "wait" : ""}`} />}</div>;
}

/** Render @mentions, `code` and #memory refs. */
export function Rich({ text }: { text: string }): ReactNode {
  return String(text ?? "").split(/(@[A-Za-z][\w-]*|`[^`]+`|#[a-z][\w/.-]*)/g).map((p, i) =>
    p.startsWith("@") ? <span key={i} className={`tag ${p.toLowerCase() === "@you" ? "you" : ""}`}>{p}</span>
    : p.startsWith("`") ? <code key={i}>{p.slice(1, -1)}</code>
    : p.startsWith("#") && p.length > 2 ? <span key={i} className="tag">{p}</span> : p);
}

export function ago(ts: number | null | undefined) {
  if (!ts) return "—";
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  return s < 45 ? "just now" : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`;
}
export const since = (ts: number | null | undefined) => { const a = ago(ts); return a === "just now" || a === "—" ? a : `${a} ago`; };
export const until = (ts: number | null | undefined) => {
  if (!ts) return "—";
  const s = Math.round((ts - Date.now()) / 1000);
  return s < 60 ? "<1m" : s < 3600 ? `${Math.round(s / 60)}m` : s < 86400 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`;
};
export const clock = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export const usd = (n: number | null | undefined, d = 2) => (n === null || n === undefined ? "—" : `$${n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(d)}`);
export const pct = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${Math.round(n * 100)}%`);
export const num = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}k` : String(Math.round(n)));
/** "claude-sonnet-5-5" → "Sonnet 5.5"; models from other providers ("key_x:org/model") show their own id. */
export const modelLabel = (m: string) => m === "-" ? "deterministic" : /^key_[^:]+:/.test(m) ? m.replace(/^key_[^:]+:/, "").split("/").pop()! : m.replace(/^claude-/, "").replace(/-(\d+)-(\d+)$/, " $1.$2").replace(/-(\d+)$/, " $1").replace(/^./, (c) => c.toUpperCase());

export function StatusChip({ status }: { status: string }) {
  const map: Record<string, [string, string]> = {
    queued: ["queued", ""], in_progress: ["in progress", "c-acc"], blocked: ["needs you", "c-coral"], done: ["done", "c-green"],
    failed: ["failed", "c-red"], running: ["building", "c-acc"], wrapping: ["wrapping up", "c-acc"],
  };
  const [label, cls] = map[status] ?? [status, ""];
  return <span className={`chip ${cls}`}>{label}</span>;
}

export function Top({ title, sub, children, chips }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; chips?: ReactNode }) {
  return <div className="top"><BackButton /><h1>{title}</h1>{chips}{sub && <span className="sub">{sub}</span>}<div className="right">{children}</div></div>;
}

export function Modal({ title, onClose, children, foot, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; foot?: ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  return <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className={`modal ${wide ? "wide" : ""}`} role="dialog"><h3>{title}</h3><div className="body">{children}</div>{foot && <div className="foot">{foot}</div>}</div>
  </div>;
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) {
  return <button className={`toggle ${on ? "on" : ""}`} onClick={() => onChange(!on)} aria-pressed={on} aria-label={label} />;
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: T[]; onChange: (v: T) => void }) {
  return <div className="seg">{options.map((o) =>
    <button key={o} className={value === o ? `on ${o}` : ""} onClick={() => onChange(o)}>{o[0].toUpperCase() + o.slice(1)}</button>)}</div>;
}

export function Bar({ value, tone = "" }: { value: number; tone?: "" | "coral" | "green" }) {
  return <div className={`bar ${tone}`}><i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><b>{title}</b>{children}</div>;
}

const P: Record<string, ReactNode> = {
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></>,
  palette: <><path d="M12 3a9 9 0 1 0 0 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10.5" cy="7.5" r="1" /><circle cx="15" cy="7.5" r="1" /></>,
  trash: <><path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13" /><path d="M10 11v5.5M14 11v5.5" /></>,
  feed: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" /></>,
  chat: <><path d="M4 5h16v11H9l-5 4z" /><path d="M8 9.5h8M8 12.5h5" /></>,
  send: <><path d="M4 12 20 4l-6 16-3-7z" /><path d="m11 13 9-9" /></>,
  smile: <><circle cx="12" cy="12" r="8.5" /><path d="M8.5 14a4 4 0 0 0 7 0M9 9.5v.01M15 9.5v.01" /></>,
  build: <><circle cx="12" cy="5" r="2.2" /><circle cx="5" cy="18" r="2.2" /><circle cx="19" cy="18" r="2.2" /><path d="M11 7 6.2 16M13 7l4.8 9M7.3 18h9.4" /></>,
  inbox: <><path d="M4 13h4l1.5 3h5L16 13h4" /><path d="M5 5h14l1 8v6H4v-6z" /></>,
  review: <><path d="M7 4v12M7 16a3 3 0 1 0 0 .01M17 20V9a4 4 0 0 0-4-4h-2" /><path d="m13 3-2 2 2 2" /></>,
  agents: <><path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z" /><circle cx="12" cy="11" r="2.5" /><path d="M8 17c1-2 2.4-3 4-3s3 1 4 3" /></>,
  memory: <><path d="M5 5h14M5 10h14M5 15h9M5 20h6" /></>,
  machines: <><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4M7 9l2 2-2 2M12 13h4" /></>,
  connections: <><path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5" /></>,
  automations: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 4v5h-5" /></>,
  runs: <><path d="M3 12h4l3-7 4 14 3-7h4" /></>,
  evals: <><path d="m5 12.5 4.5 4.5L19 7.5" /></>,
  wallet: <><path d="M4 7h14a2 2 0 0 1 2 2v9H6a2 2 0 0 1-2-2z" /><path d="M4 7V6a2 2 0 0 1 2-2h10v3M16 13h1" /></>,
  governance: <><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" /><path d="m9 12 2 2 4-4" /></>,
  skills: <><path d="M4 6.5 12 3l8 3.5-8 3.5z" /><path d="m4 11.5 8 3.5 8-3.5M4 16.5 12 20l8-3.5" /></>,
  keys: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8-8M16 7l3 3" /></>,
  chevron: <path d="m7 10 5 5 5-5" />, plus: <path d="M12 5v14M5 12h14" />, check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />, warn: <><path d="M12 4 2.5 20h19z" /><path d="M12 10v4M12 17v.01" /></>,
  arrow: <path d="M5 12h14m-5-5 5 5-5 5" />, share: <><path d="M4 12v7h16v-7M12 3v12M7 8l5-5 5 5" /></>,
  attach: <path d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L14 7" />,
  terminal: <><path d="m5 8 4 4-4 4M12 17h7" /></>, file: <><path d="M6 3h8l5 5v13H6z" /><path d="M14 3v5h5" /></>,
  pause: <path d="M8 5v14M16 5v14" />, play: <path d="m7 5 12 7-12 7z" />, external: <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v6H4V6h6" /></>,
  bolt: <path d="M13 3 5 14h6l-1 7 8-11h-6z" />, search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.5-4.5" /></>,
  star: <path d="m12 4 2.4 5 5.6.6-4.2 3.8 1.2 5.6-5-2.9-5 2.9 1.2-5.6L4 9.6 9.6 9z" />, download: <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" />,
};
export function Icon({ name, size = 16, stroke = 1.8 }: { name: keyof typeof P | string; size?: number; stroke?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{P[name]}</svg>;
}

/** Big service letter tile for MCP servers. */
const SVC: Record<string, string> = { stripe: "#635BFF", github: "#57606A", slack: "#4A154B", sentry: "#362D59", linear: "#5E6AD2", notion: "#787774",
  figma: "#F24E1E", cloudflare: "#F38020", resend: "#52525B", supabase: "#3ECF8E", postgres: "#336791" };
export function ServiceTile({ name, size = 36 }: { name: string; size?: number }) {
  return <div className="svc" style={{ background: SVC[name.toLowerCase()] ?? colorOf(name), width: size, height: size, fontSize: size * .45 }}>{name.charAt(0).toUpperCase()}</div>;
}

/** Link to an API URL. The API origin is only known in the browser, so the href is set after mount (no hydration mismatch). */
export function ApiLink({ path, className = "btn", children }: { path: string; className?: string; children: ReactNode }) {
  const [href, setHref] = useState<string | undefined>(undefined);
  useEffect(() => { import("@/lib/api").then((m) => setHref(`${m.API}${path}`)); }, [path]);
  return <a className={className} href={href}>{children}</a>;
}

/** Animates a number from its previous value to the new one (respects reduced motion). */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setShown(value); from.current = value; return; }
    const start = performance.now(), a = from.current, dur = 700;
    let raf = 0;
    const step = (t: number) => { const k = Math.min(1, (t - start) / dur), e = 1 - Math.pow(1 - k, 3); setShown(a + (value - a) * e); if (k < 1) raf = requestAnimationFrame(step); else from.current = value; };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{format(shown)}</>;
}

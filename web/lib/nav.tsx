"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

/** In-app history, so a Back button can return you to the section you came from (and say which one). */
const KEY = "vpie.nav";
let stack: string[] = [];
const subs = new Set<() => void>();
const emit = () => { try { sessionStorage.setItem(KEY, JSON.stringify(stack)); } catch {} subs.forEach((f) => f()); };
if (typeof window !== "undefined") { try { stack = JSON.parse(sessionStorage.getItem(KEY) ?? "[]"); } catch { stack = []; } }

/** Call once, high in the tree: records each section you visit. Going to the page before the current one counts as going back. */
export function useNavTracker() {
  const path = usePathname();
  useEffect(() => {
    if (!path) return;
    const top = stack[stack.length - 1];
    if (top === path) return;
    if (stack[stack.length - 2] === path) stack = stack.slice(0, -1); // back (our button, the browser's, or Alt+←)
    else stack = [...stack, path].slice(-30);
    emit();
  }, [path]);
}

const LABELS: Record<string, string> = {
  "/": "Squad Feed", "/chat/": "Squad Chat", "/build/": "Live Build", "/artifacts/": "Artifacts", "/inbox/": "Inbox", "/review/": "Review",
  "/agents/": "Agents", "/agents/new/": "New agent", "/skills/": "Skills", "/memory/": "Memory", "/connections/": "Connections", "/automations/": "Automations",
  "/machines/": "Remote machines", "/runs/": "Runs & Traces", "/evals/": "Evals", "/wallet/": "Wallet & Cache", "/governance/": "Governance",
  "/settings/": "Models & Keys", "/profile/": "Profile",
};
export const labelFor = (p: string) => LABELS[p.endsWith("/") ? p : `${p}/`] ?? LABELS[p] ?? "previous page";

const read = () => stack;
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** Where Back goes, or null on the first page you opened. */
export function usePrevious(): string | null {
  const s = useSyncExternalStore(sub, read, () => [] as string[]);
  return s.length > 1 ? s[s.length - 2] : null;
}

export function BackButton() {
  const prev = usePrevious();
  const router = useRouter();
  if (!prev) return null;
  const label = labelFor(prev);
  return <button className="back-btn" onClick={() => router.push(prev)} title={`Back to ${label} (Alt+←)`} aria-label={`Back to ${label}`}>
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6" /></svg>
    <span className="back-lbl">{label}</span>
  </button>;
}

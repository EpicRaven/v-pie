"use client";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type RefObject } from "react";

/** Unsent text, kept per field while you move between sections (and across a reload, for this window).
 *  Never keys, tokens or passwords. */
const KEY = "vpie.drafts";
let drafts: Record<string, string> = {};
if (typeof window !== "undefined") { try { drafts = JSON.parse(sessionStorage.getItem(KEY) ?? "{}"); } catch { drafts = {}; } }
let saveT: any = null;
const persist = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { sessionStorage.setItem(KEY, JSON.stringify(drafts)); } catch {} }, 150); };
export const getDraft = (k: string) => drafts[k] ?? "";
export function setDraft(k: string, v: string) {
  if (v) drafts[k] = v.slice(0, 50_000); else delete drafts[k];
  persist();
}

/** useState that remembers its value under `key` (switching key loads that key's draft). */
export function useDraft(key: string): [string, (v: string) => void] {
  const [v, setV] = useState(""); // filled right after mount: the static page was built without your drafts
  useEffect(() => { setV(getDraft(key)); }, [key]);
  const set = useCallback((x: string) => { setV(x); setDraft(key, x); }, [key]);
  return [v, set];
}

// ---- attached files waiting to go with a task: memory first, IndexedDB so they also survive a reload ----
const files = new Map<string, File[]>();
const DB = "vpie-drafts", STORE = "files";
function idb(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }
    catch { res(null); }
  });
}
// A fresh window starts with no attached files, like the text drafts (sessionStorage) do.
let fresh: Promise<void> | null = null;
function startFresh() {
  if (fresh) return fresh;
  let mark = true; try { mark = !sessionStorage.getItem("vpie.drafts.files"); sessionStorage.setItem("vpie.drafts.files", "1"); } catch {}
  fresh = !mark ? Promise.resolve() : idb().then((db) => { if (db) db.transaction(STORE, "readwrite").objectStore(STORE).clear(); });
  return fresh;
}
export async function loadFiles(k: string): Promise<File[]> {
  await startFresh();
  if (files.has(k)) return files.get(k)!;
  const db = await idb(); if (!db) return [];
  return new Promise((res) => {
    const q = db.transaction(STORE).objectStore(STORE).get(k);
    q.onsuccess = () => { const v = (q.result ?? []) as { name: string; type: string; blob: Blob }[]; const fs = v.map((x) => new File([x.blob], x.name, { type: x.type })); files.set(k, fs); res(fs); };
    q.onerror = () => res([]);
  });
}
export async function saveFiles(k: string, fs: File[]) {
  if (fs.length) files.set(k, fs); else files.delete(k);
  await startFresh();
  const db = await idb(); if (!db) return;
  const tx = db.transaction(STORE, "readwrite").objectStore(STORE);
  if (fs.length) tx.put(fs.map((f) => ({ name: f.name, type: f.type, blob: f })), k); else tx.delete(k);
}

// ---- every other text field in the app, without touching each page ----
const SECRET = /key|token|secret|password|passphrase|credential/i;
type Field = HTMLInputElement | HTMLTextAreaElement;
function eligible(el: Element): el is Field {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled && !el.closest("[data-no-draft]");
  if (!(el instanceof HTMLInputElement)) return false;
  const t = (el.getAttribute("type") ?? "text").toLowerCase();
  if (!["text", "search", "url", "email", "number", "tel"].includes(t)) return false;
  if (el.readOnly || el.disabled || el.closest("[data-no-draft]")) return false;
  const hint = `${el.name} ${el.id} ${el.placeholder} ${el.getAttribute("aria-label") ?? ""} ${el.autocomplete}`;
  return !SECRET.test(hint);
}
function fieldKey(el: Field, path: string): string {
  const all = [...document.querySelectorAll("input, textarea")].filter(eligible);
  const id = el.getAttribute("data-draft") || el.name || el.id || el.getAttribute("aria-label") || el.placeholder;
  const same = id ? all.filter((x) => (x.getAttribute("data-draft") || x.name || x.id || x.getAttribute("aria-label") || x.placeholder) === id) : all;
  return `f:${path}|${id || "field"}#${same.indexOf(el)}`;
}
function setNative(el: Field, v: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, v);
  el.dispatchEvent(new Event("input", { bubbles: true })); // React sees it as typing
}

/** Mount once in the shell. Saves what you type in any text field and puts it back when you return to that section. */
export function useFieldDrafts() {
  const path = usePathname() ?? "/";
  useEffect(() => {
    const seen = new WeakSet<Element>();
    const restore = (el: Field) => {
      if (seen.has(el)) return; seen.add(el);
      const saved = drafts[fieldKey(el, path)];
      if (saved && saved !== el.value) setNative(el, saved); // your unsent text wins over a default the page put there
    };
    const scan = () => document.querySelectorAll("input, textarea").forEach((el) => { if (eligible(el)) restore(el); });
    // Snapshot fields already restored: catches a field the page cleared itself (after sending).
    const sync = () => document.querySelectorAll("input, textarea").forEach((el) => { if (eligible(el) && seen.has(el)) setDraft(fieldKey(el, path), el.value); });
    const onInput = (e: Event) => { const el = e.target as Element; if (eligible(el)) { seen.add(el); setDraft(fieldKey(el, path), el.value); } };
    const t0 = requestAnimationFrame(scan);
    const mo = new MutationObserver(() => requestAnimationFrame(scan));
    mo.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("input", onInput, true);
    document.addEventListener("pointerdown", sync, true);
    const iv = setInterval(sync, 1000);
    return () => { cancelAnimationFrame(t0); mo.disconnect(); document.removeEventListener("input", onInput, true); document.removeEventListener("pointerdown", sync, true); clearInterval(iv); sync(); };
  }, [path]);
}

/** Keeps a message box ready: focused when the view opens, and any key you type while nothing else has focus goes into it. */
export function useTypeAnywhere(ref: RefObject<HTMLTextAreaElement | null>, key: string) {
  useEffect(() => { const t = setTimeout(() => ref.current?.focus({ preventScroll: true }), 60); return () => clearTimeout(t); }, [ref, key]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = ref.current; if (!el || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const a = document.activeElement as HTMLElement | null;
      if (a && a !== document.body && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
      if (document.querySelector(".modal, [role=dialog]")) return;
      if (e.key.length !== 1 && e.key !== "Backspace") return; // printable keys only; shortcuts like j/k on Inbox use their own pages
      el.focus({ preventScroll: true }); // the key then lands in the box
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ref]);
}

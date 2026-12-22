"use client";
import { useEffect, useState } from "react";
import { post } from "./api";
import { loadFiles, saveFiles, useDraft } from "./drafts";

const MAX = 8 * 1024 * 1024;
export const readB64 = (f: File) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = () => rej(new Error("couldn't read the file")); r.readAsDataURL(f);
});
export const sendFile = async (squadId: string, f: File, note: string) => post("/api/uploads", { squadId, name: f.name, data: await readB64(f), note });

/** Text and attachments for one composer. Both are kept per squad (and per mode) while you move around the app,
 *  so the feed and the chat show the same unsent draft. */
export function useComposer(squadId: string | null, asTask: boolean, onNew: (id: string) => void, toast: (m: string) => void) {
  const key = `composer:${squadId ?? "new"}:${asTask ? "task" : "post"}`;
  const [text, setText] = useDraft(key);
  const fileKey = `files:${squadId ?? "new"}`;
  const [staged, setStagedRaw] = useState<File[]>([]);
  useEffect(() => { let live = true; setStagedRaw([]); loadFiles(fileKey).then((fs) => live && setStagedRaw(fs)); return () => { live = false; }; }, [fileKey]);
  const setStaged = (f: (c: File[]) => File[]) => setStagedRaw((c) => { const n = f(c); saveFiles(fileKey, n); return n; });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (): Promise<"task" | "post" | null> => {
    const t = text.trim(); if (!t || busy) return null;
    setBusy(true); setErr(null);
    try {
      if (asTask) {
        const names = staged.map((f) => f.name);
        const r = await post("/api/tasks", { text: names.length ? `${t}\n\nAttached files (in the workspace under uploads/): ${names.join(", ")}` : t });
        for (const f of staged) await sendFile(r.squadId, f, "").catch((x) => setErr(`${f.name}: ${(x as Error).message}`));
        setStaged(() => []); setText(""); onNew(r.squadId); return "task";
      }
      await post("/api/posts", { squadId, text: t }); setText(""); return "post";
    } catch (e) { setErr((e as Error).message); return null; } finally { setBusy(false); }
  };
  /** In an open squad a file goes straight in; for a new task it waits (and is remembered) until the task is dropped. */
  const upload = async (fs: File[]) => {
    const ok = fs.filter((f) => f.size <= MAX);
    if (ok.length < fs.length) setErr("Files up to 8 MB each.");
    if (!ok.length) return;
    if (asTask) { setStaged((cur) => [...cur, ...ok.filter((f) => !cur.some((c) => c.name === f.name))].slice(0, 10)); return; }
    for (const f of ok) await sendFile(squadId!, f, text.trim()).then(() => toast(`Shared ${f.name} with the squad`)).catch((e) => setErr(e.message));
    setText("");
  };
  const unstage = (f: File) => setStaged((c) => c.filter((x) => x !== f));
  return { text, setText, staged, unstage, upload, submit, busy, err, setErr };
}

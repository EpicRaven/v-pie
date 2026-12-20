"use client";
export const API = process.env.NEXT_PUBLIC_API_URL ?? (typeof window !== "undefined" && window.location.port === "3000" ? "http://localhost:4000" : "");

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method: init?.method ?? "GET",
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
  return data as T;
}

export function wsUrl() {
  const base = API || window.location.origin;
  return base.replace(/^http/, "ws") + "/ws";
}

export interface VEvent { id: number; ts: number; squadId: string; type: string; actor: string; data: any }
export interface Task { id: string; squadId: string; parentId: string | null; title: string; detail: string; agent: string;
  stage: "plan" | "build" | "verify" | "done"; status: string; progress: number }
export interface InboxItem { id: string; squadId: string; kind: string; agent: string; title: string; detail: any; risk: string; status: string; response: string | null; ts: number }
export interface Agent { id: string; name: string; role: string; kind: "llm" | "system"; model: string; effort: string; prompt: string; budgetTaskUsd: number; builtin: boolean }

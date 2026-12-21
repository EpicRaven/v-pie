"use client";
export const API = process.env.NEXT_PUBLIC_API_URL ?? (typeof window !== "undefined" && window.location.port === "3000" ? "http://localhost:4000" : "");

export async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(`${API}${path}`, {
    method: init?.method ?? (init?.body !== undefined ? "POST" : "GET"),
    headers: init?.body !== undefined ? { "content-type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error ?? `HTTP ${r.status}`);
  return data as T;
}
export const post = <T = any>(path: string, body: unknown = {}) => api<T>(path, { method: "POST", body });
export const patch = <T = any>(path: string, body: unknown) => api<T>(path, { method: "PATCH", body });
export const put = <T = any>(path: string, body: unknown) => api<T>(path, { method: "PUT", body });
export const del = <T = any>(path: string) => api<T>(path, { method: "DELETE" });
export const previewUrl = (squadId: string, p: string) => `${API}/preview/${squadId}/${p.split("/").map(encodeURIComponent).join("/")}`;
export const fileUrl = (p: string) => `${API}${p}`;

export function wsUrl() {
  const base = API || window.location.origin;
  return base.replace(/^http/, "ws") + "/ws";
}

export interface VEvent { id: number; ts: number; squadId: string; type: string; actor: string; data: any }
export interface Task { id: string; squadId: string; parentId: string | null; title: string; detail: string; agent: string;
  stage: "plan" | "build" | "verify" | "done"; status: string; progress: number; createdAt: number; updatedAt: number }
export interface InboxItem { id: string; squadId: string; squadTitle?: string | null; kind: string; agent: string; title: string; detail: any; risk: string; status: string; response: string | null; ts: number }
export interface Agent { id: string; name: string; role: string; kind: "llm" | "system"; model: string; effort: string; prompt: string;
  budgetTaskUsd: number; builtin: boolean; version?: number; tasks?: string[]; tools?: string[]; autonomy?: "strict" | "default" | "auto";
  dailyBudgetUsd?: number; bio?: string; skills?: string[] }
export interface Squad { id: string; title: string; status: string; created_at: number; kind?: string; origin?: string | null; paused?: number; review?: string | null; cost?: number; pending?: number }
export interface Model { id: string; display_name: string; max_input_tokens: number }

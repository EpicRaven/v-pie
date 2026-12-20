export type AgentId = string;

export interface AgentDef {
  id: AgentId;
  name: string;
  role: string;
  /** "llm" agents run a model loop; "system" agents (Hook, Plug, Ledger) are deterministic services. */
  kind: "llm" | "system";
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  prompt: string;
  budgetTaskUsd: number;
  builtin: boolean;
}

export type TaskStatus = "queued" | "in_progress" | "blocked" | "done" | "failed";

export interface Task {
  id: string;
  squadId: string;
  parentId: string | null;
  title: string;
  detail: string;
  agent: AgentId;
  stage: "plan" | "build" | "verify" | "done";
  status: TaskStatus;
  progress: number;
  createdAt: number;
  updatedAt: number;
}

export interface VEvent {
  id: number;
  ts: number;
  squadId: string;
  type: string;
  actor: string;
  data: Record<string, unknown>;
}

export type InboxKind = "approval" | "question" | "connection" | "budget" | "mention";

export interface InboxItem {
  id: string;
  squadId: string;
  kind: InboxKind;
  agent: AgentId;
  title: string;
  detail: Record<string, unknown>;
  risk: "low" | "medium" | "high";
  status: "pending" | "approved" | "denied" | "answered" | "dismissed";
  response: string | null;
  ts: number;
}

export interface Job {
  id: string;
  squadId: string;
  agentId: AgentId;
  taskId: string | null;
  prompt: string;
  kind: "plan" | "work" | "mention" | "wrapup";
}

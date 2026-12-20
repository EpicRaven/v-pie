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
  /** Edits bump this; evals compare versions. */
  version?: number;
  /** Kinds of work it claims (also used by Atlas and the mock router). */
  tasks?: string[];
  /** Tool groups it may use: files.read, files.write, shell, memory, connections, ask. Empty = all. */
  tools?: string[];
  autonomy?: "strict" | "default" | "auto";
  dailyBudgetUsd?: number;
  bio?: string;
  /** Installed skill ids (owner/repo/name) this agent can load with use_skill. */
  skills?: string[];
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

export type InboxKind = "approval" | "question" | "connection" | "budget" | "mention" | "skill";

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
  /** Eval runs: no human, no chatter. */
  eval?: boolean;
}

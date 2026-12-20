import { getAgent } from "./agents.js";
import { bus, emit } from "./bus.js";
import { db, json } from "./db.js";
import { createItem, resolveItem } from "./inbox.js";
import { getSetting } from "./settings.js";
import { searchCatalog } from "./skills.js";
import { getTask } from "./tasks.js";
import type { Task, VEvent } from "./types.js";

/** Scout: reads the skills catalog for the squad and recommends skills to install,
 *  before the build (when Atlas posts the plan) and mid-build (when an agent fails or gets stuck).
 *  It never installs anything; you review each SKILL.md first. It ranks by keywords, so it makes
 *  no model calls and costs nothing. */

export interface Suggestion { skillId: string; name: string; repo: string; description: string; official: boolean; installs: number;
  agent: string; taskId: string; taskTitle: string; installed: boolean }

const STOP = new Set(("a an and the to of for in on with into from by as at or be is are it its this that these those our your their my me we you they " +
  "add build make create write update fix use using do does get set new page pages first then also each all any some more most very just " +
  "task tasks subtask squad agent agents work end verify check simple basic small quick v1 run runs").split(" "));

export function keywords(text: string, max = 6): string[] {
  const seen = new Set<string>();
  for (const w of text.toLowerCase().replace(/[^a-z0-9+#.\- ]/g, " ").split(/\s+/)) {
    const k = w.replace(/^[.\-]+|[.\-]+$/g, "");
    if (k.length > 2 && !STOP.has(k) && !/^\d+$/.test(k)) seen.add(k);
    if (seen.size >= max) break;
  }
  return [...seen];
}

/** Rank catalog skills for one task: search each keyword, reward skills that match several of them. */
export function suggestFor(task: Pick<Task, "id" | "title" | "detail" | "agent">, exclude = new Set<string>(), limit = 2): Suggestion[] {
  const kws = keywords(`${task.title} ${task.detail}`);
  if (!kws.length) return [];
  const agent = getAgent(task.agent);
  const has = new Set(agent?.skills ?? []);
  const acc = new Map<string, { item: ReturnType<typeof searchCatalog>["items"][number]; hits: number; score: number }>();
  for (const kw of kws) {
    const r = searchCatalog(kw, "", "installs", 0, 40);
    r.items.forEach((item, i) => {
      const cur = acc.get(item.id) ?? { item, hits: 0, score: 0 };
      cur.hits++; cur.score += 40 - i;
      acc.set(item.id, cur);
    });
  }
  const need = Math.min(2, kws.length);
  return [...acc.values()]
    .filter((x) => x.hits >= need && !has.has(x.item.id) && !exclude.has(x.item.id))
    .map((x) => ({ ...x, rank: x.hits * 100 + x.score + Math.log10(x.item.installs + 1) * 6 + (x.item.official ? 15 : 0) }))
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ item }) => ({ skillId: item.id, name: item.name, repo: item.repo, description: item.description.slice(0, 220), official: item.official,
      installs: item.installs, agent: task.agent, taskId: task.id, taskTitle: task.title, installed: item.installed }));
}

const enabled = () => getSetting<boolean>("scout.enabled", true);
const isEval = (squadId: string) => (db.prepare("SELECT kind FROM squads WHERE id = ?").get(squadId) as any)?.kind === "eval";
const suggested = new Map<string, Set<string>>(); // squad → skill ids already suggested
const troubled = new Set<string>(); // task ids already looked at after a failure

function post(squadId: string, intro: string, list: Suggestion[], title: string) {
  const name = (id: string) => getAgent(id)?.name ?? id;
  const lines = list.map((s) => `• ${s.name} for ${name(s.agent)} (“${s.taskTitle}”)`).join("\n");
  // No @mentions: a tag would wake the agent and spend credits.
  emit(squadId, "post", "scout", { text: `${intro}\n${lines}\nReview them in your Inbox; nothing installs without you.`, mentions: [] });
  createItem(squadId, "skill", "scout", title, { suggestions: list }, "low");
}

export function scoutPlan(squadId: string, tasks: Task[]) {
  if (!enabled() || isEval(squadId)) return [];
  const seen = suggested.get(squadId) ?? new Set<string>();
  const list: Suggestion[] = [];
  for (const t of tasks) for (const s of suggestFor(t, seen, 1)) { seen.add(s.skillId); list.push(s); }
  suggested.set(squadId, seen);
  if (list.length) post(squadId, "Before the squad starts: skills that fit this plan.", list.slice(0, 4), `${list.length} skill${list.length > 1 ? "s" : ""} for this plan`);
  return list;
}

export function scoutTrouble(squadId: string, task: Task, why: string) {
  if (!enabled() || isEval(squadId) || troubled.has(task.id)) return [];
  troubled.add(task.id);
  const seen = suggested.get(squadId) ?? new Set<string>();
  const list = suggestFor(task, seen, 2);
  list.forEach((s) => seen.add(s.skillId));
  suggested.set(squadId, seen);
  if (list.length) post(squadId, `${getAgent(task.agent)?.name ?? task.agent} ${why} on “${task.title}”. A skill might help next time:`, list, `Skills that could unblock ${getAgent(task.agent)?.name ?? task.agent}`);
  return list;
}

/** Close a suggestion card once every skill on it is installed and attached to its agent. */
export function recheckSuggestions() {
  const items = db.prepare("SELECT id, detail FROM inbox WHERE kind = 'skill' AND status = 'pending'").all() as any[];
  for (const it of items) {
    const list = json<{ suggestions: Suggestion[] }>(it.detail, { suggestions: [] }).suggestions;
    if (list.length && list.every((s) => (getAgent(s.agent)?.skills ?? []).includes(s.skillId))) resolveItem(it.id, { decision: "approved" }, "scout");
  }
}

export function startScout() {
  bus.on("event", (e: VEvent) => {
    try {
      if (e.type === "plan.created") scoutPlan(e.squadId, (e.data.taskIds as string[] ?? []).map((id) => getTask(id)!).filter(Boolean));
      else if (e.type === "task.updated" && (e.data.task as Task)?.status === "failed" && (e.data.task as Task)?.parentId) scoutTrouble(e.squadId, e.data.task as Task, "got stuck");
    } catch (err) { console.error("scout:", (err as Error).message); }
  });
}

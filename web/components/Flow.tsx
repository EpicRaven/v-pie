"use client";
import type { Task, VEvent } from "@/lib/api";
import { Avatar, Rich, ago, nameOf } from "./ui";

const STAGES: { key: Task["stage"]; label: string }[] = [
  { key: "plan", label: "Plan" }, { key: "build", label: "Build" }, { key: "verify", label: "Verify" }, { key: "done", label: "Done" },
];

/** A streamlined pipeline: stages top to bottom, compact task cards, a moving pulse on the
 *  active stage's rail. Driven entirely by task.* events, so motion means real work. */
export function Flow({ tasks, events, status }: { tasks: Task[]; events: VEvent[]; status?: string }) {
  const root = tasks.find((t) => !t.parentId);
  const subs = tasks.filter((t) => t.parentId);
  const working = new Set(events.slice(-60).filter((e) => e.type === "agent.thinking" || e.type === "tool.call").map((e) => e.data?.taskId).filter(Boolean));
  const inStage = (k: Task["stage"]) =>
    k === "plan" ? (root ? [root] : []) : subs.filter((t) => (t.status === "done" ? "done" : t.stage) === k);
  const planDone = subs.length > 0;
  const stageState = (k: Task["stage"]) => {
    if (status === "done") return "complete";
    if (k === "plan") return planDone ? "complete" : root ? "active" : "";
    if (k === "done") return "";
    const list = subs.filter((t) => t.stage === k || (t.status === "done" && (t.agent === "sentinel" ? k === "verify" : k === "build")));
    if (list.some((t) => t.status === "in_progress" || t.status === "blocked")) return "active";
    return list.length > 0 && list.every((t) => t.status === "done" || t.status === "failed") ? "complete" : "";
  };
  const ticker = events.filter((e) => ["tool.finished", "resource.shared", "file.written", "connection.granted"].includes(e.type)).slice(-5).reverse();
  const pct = root ? (status === "done" ? 100 : root.progress) : 0;

  return <div>
    <div className="row" style={{ justifyContent: "space-between" }}>
      <b style={{ fontSize: 14 }}>Build flow</b>
      <span className="sub">{subs.filter((t) => t.status === "done").length}/{subs.length || "–"} tasks · {Math.round(pct)}%</span>
    </div>
    <div className="bar" style={{ marginTop: 10, height: 6 }}><i style={{ width: `${pct}%` }} /></div>
    <div className="flow">
      {STAGES.map((s) => {
        const list = inStage(s.key);
        return <div key={s.key} className={`stage ${stageState(s.key)}`}>
          <div className="node" />
          <h4>{s.label}<span className="muted" style={{ fontWeight: 500, textTransform: "none", letterSpacing: 0 }}>{list.length || ""}</span></h4>
          {list.length > 0 && <div className="tcards">
            {list.map((t) => {
              const isRoot = !t.parentId;
              const busy = working.has(t.id) || (isRoot && !planDone && status !== "done");
              const cls = t.status === "blocked" ? "blocked" : busy && t.status !== "done" ? "working" : "";
              return <div key={t.id} className={`tc ${cls}`}>
                <div className="r1"><Avatar id={t.agent} size="sm" live={busy && t.status !== "done"} />
                  <span className="ttl" title={t.title}>{t.title}</span>
                  {t.status === "blocked" && <span className="chip warn">needs you</span>}
                  {t.status === "failed" && <span className="chip err">failed</span>}
                </div>
                {!isRoot && <div className="meta"><span>{nameOf(t.agent)}</span><div className="bar"><i style={{ width: `${t.progress}%` }} /></div><span>{t.progress}%</span></div>}
              </div>;
            })}
          </div>}
        </div>;
      })}
    </div>
    {ticker.length > 0 && <div className="ticker">
      <b style={{ fontSize: 12, color: "var(--ink)" }}>Live activity</b>
      {ticker.map((e) => <div key={e.id}><Avatar id={e.actor} size="sm" />
        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {e.type === "tool.finished" ? <>ran <code className="mono">{e.data.command}</code>{e.data.cached ? " · cached" : ""}</>
            : e.type === "resource.shared" ? <>shared <code className="mono">{e.data.path}</code> → <Rich text={(e.data.to ?? []).map((x: string) => "@" + nameOf(x)).join(" ")} /></>
            : e.type === "file.written" ? <>wrote <code className="mono">{e.data.path}</code></>
            : <>connected {e.data.service}</>}
        </span><span className="muted">{ago(e.ts)}</span></div>)}
    </div>}
  </div>;
}

import { parseLooseJson } from "./parse";
import type { AgentId } from "./agents";
import type { Task, TaskStatus } from "./store";

export const TASK_STATUSES: TaskStatus[] = [
  "queued",
  "planning",
  "executing",
  "evaluating",
  "blocked",
  "failed",
  "cancelled",
  "completed",
];

export interface TaskEvaluation {
  decision: "complete" | "continue" | "blocked";
  checks: { criterion: string; pass: boolean; evidence: string }[];
  feedback: string;
  passed: boolean;
}

const activeStatuses = new Set<TaskStatus>(["planning", "executing", "evaluating"]);
const agentIds: AgentId[] = ["Kelly", "Stanley", "Keisha", "Cookie", "Tyrone"];

const transitions: Record<TaskStatus, TaskStatus[]> = {
  queued: ["planning", "executing", "blocked", "failed", "cancelled", "completed"],
  planning: ["executing", "blocked", "failed", "cancelled"],
  executing: ["evaluating", "blocked", "failed", "cancelled"],
  evaluating: ["executing", "completed", "blocked", "failed", "cancelled"],
  blocked: ["queued", "cancelled", "completed"],
  failed: ["queued", "cancelled", "completed"],
  cancelled: ["queued", "completed"],
  completed: ["queued"],
};

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

export function normalizeTask(value: unknown): Task | null {
  if (!value || typeof value !== "object") return null;
  const task = value as Record<string, unknown>;
  if (
    typeof task["id"] !== "string" ||
    typeof task["title"] !== "string" ||
    typeof task["at"] !== "number" ||
    typeof task["done"] !== "boolean"
  )
    return null;

  const id = task["id"];
  const title = task["title"];
  const at = task["at"];
  const done = task["done"];
  const started = task["started"] === true;
  const savedStatus = TASK_STATUSES.find((status) => status === task["status"]);
  const status: TaskStatus = savedStatus ?? (done ? "completed" : "queued");
  return {
    id,
    title,
    at,
    done: status === "completed",
    status: activeStatuses.has(status) ? "queued" : status,
    ...(agentIds.includes(task["agent"] as AgentId) ? { agent: task["agent"] as AgentId } : {}),
    ...(typeof task["due"] === "number" ? { due: task["due"] } : {}),
    ...(typeof task["notified"] === "boolean" ? { notified: task["notified"] } : {}),
    ...(typeof task["started"] === "boolean" ? { started: task["started"] } : {}),
    executionEnabled:
      typeof task["executionEnabled"] === "boolean" ? task["executionEnabled"] : started,
    ...(typeof task["parentId"] === "string" ? { parentId: task["parentId"] } : {}),
    ...(Array.isArray(task["dependsOn"]) ? { dependsOn: strings(task["dependsOn"]) } : {}),
    ...(typeof task["objective"] === "string" ? { objective: task["objective"] } : {}),
    ...(typeof task["deliverable"] === "string" ? { deliverable: task["deliverable"] } : {}),
    ...(Array.isArray(task["constraints"]) ? { constraints: strings(task["constraints"]) } : {}),
    ...(Array.isArray(task["acceptanceCriteria"])
      ? { acceptanceCriteria: strings(task["acceptanceCriteria"]) }
      : started
        ? { acceptanceCriteria: [`Provide a verifiable result for: ${title}`] }
        : {}),
    ...(typeof task["progress"] === "string" ? { progress: task["progress"] } : {}),
    ...(typeof task["result"] === "string" ? { result: task["result"] } : {}),
    ...(typeof task["error"] === "string" ? { error: task["error"] } : {}),
    ...(typeof task["attempts"] === "number" ? { attempts: task["attempts"] } : {}),
    ...(typeof task["completedAt"] === "number" ? { completedAt: task["completedAt"] } : {}),
    ...(typeof task["deliverableUrl"] === "string"
      ? { deliverableUrl: task["deliverableUrl"] }
      : {}),
  };
}

export function transitionTask(
  task: Task,
  status: TaskStatus,
  patch: Partial<Task> = {},
  now = Date.now(),
): Task | null {
  if (!transitions[task.status].includes(status)) return null;
  const next: Task = {
    ...task,
    ...patch,
    status,
    done: status === "completed",
  };
  if (status === "completed") next.completedAt = now;
  else delete next.completedAt;
  return next;
}

export function taskCanRun(task: Task, tasks: Task[], now = Date.now()): boolean {
  if (
    task.status !== "queued" ||
    !task.executionEnabled ||
    (typeof task.due === "number" && task.due > now) ||
    task.parentId
  )
    return false;
  return (task.dependsOn ?? []).every((dependencyId) =>
    tasks.some((dependency) => dependency.id === dependencyId && dependency.status === "completed"),
  );
}

export function taskStatusLabel(status: TaskStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}

const normalize = (text: string) =>
  text
    .replace(/[*_`#>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** Evidence counts only if it is actually in the work (ignoring whitespace, case, markdown and ellipses). */
export function evidenceInWork(evidence: string, work: string): boolean {
  const haystack = normalize(work);
  const fragments = evidence
    .split(/\.{3}|…/)
    .map(normalize)
    .filter((fragment) => fragment.length >= 12);
  return fragments.length > 0 && fragments.every((fragment) => haystack.includes(fragment));
}

export function parseTaskEvaluation(
  raw: string,
  criteria: string[],
  work: string,
): TaskEvaluation | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end < start) return null;

  let parsed: unknown;
  try {
    parsed = parseLooseJson(raw.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const result = parsed as Record<string, unknown>;
  const decision = result["decision"];
  if (decision !== "complete" && decision !== "continue" && decision !== "blocked") return null;
  const rawChecks = result["checks"];
  if (!Array.isArray(rawChecks)) return null;

  const records = rawChecks.filter(
    (check: unknown): check is Record<string, unknown> => !!check && typeof check === "object",
  );
  const claimed = new Set<Record<string, unknown>>();
  const checks: TaskEvaluation["checks"] = criteria.map((criterion, index) => {
    const byName =
      records.find((r) => r["criterion"] === criterion) ??
      records.find(
        (r) =>
          typeof r["criterion"] === "string" && normalize(r["criterion"]) === normalize(criterion),
      );
    const byIndex = records[index];
    const rawCheck =
      byName ??
      (byIndex && !claimed.has(byIndex) && !criteria.includes(String(byIndex["criterion"]))
        ? byIndex
        : undefined);
    if (rawCheck) claimed.add(rawCheck);
    const evidence = typeof rawCheck?.["evidence"] === "string" ? rawCheck["evidence"].trim() : "";
    return {
      criterion,
      pass: rawCheck?.["pass"] === true && evidenceInWork(evidence, work),
      evidence,
    };
  });
  // Verified evidence for every criterion is what counts; the evaluator's own
  // "continue" verdict is advisory unless it reports a blocker.
  const passed =
    criteria.length > 0 &&
    decision !== "blocked" &&
    checks.length === criteria.length &&
    checks.every((check) => check.pass);
  return {
    decision,
    checks,
    feedback: typeof result["feedback"] === "string" ? result["feedback"] : "",
    passed,
  };
}

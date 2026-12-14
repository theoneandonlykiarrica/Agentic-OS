// Local activity trace: a readable, bounded log of workflow decisions (task status changes,
// evaluator verdicts, continuation nudges, Notion publishing, tool failures). Shown on Performance.
import { getState, setState, uid, type TraceEvent } from "./store";

const MAX = 500;

export function trace(e: Omit<TraceEvent, "id" | "at"> & { at?: number }) {
  const full: TraceEvent = {
    id: uid(),
    at: Date.now(),
    ...e,
    ...(e.detail ? { detail: e.detail.slice(0, 2000) } : {}),
  };
  setState((s) => ({ ...s, events: [full, ...(s.events ?? [])].slice(0, MAX) }));
  if (typeof console !== "undefined" && import.meta.env?.DEV)
    console.debug(
      `[agentic-os] ${full.kind}${full.agent ? ` ${full.agent}` : ""}: ${full.message}`,
    );
}

export function traceCounts(events: TraceEvent[]) {
  const count = (kind: TraceEvent["kind"], re: RegExp) =>
    events.filter((e) => e.kind === kind && re.test(e.message)).length;
  return {
    notionPublished: count("notion", /^Published/),
    notionRejected: count("notion", /^Rejected|^Failed/),
    notionSkipped: count("notion", /^Skipped|^Deferred/),
    tasksCompleted: count("task", /→ completed/),
    tasksFailed: count("task", /→ (failed|blocked)/),
    nudges: events.filter((e) => e.kind === "continue").length,
  };
}

export const clearTrace = () => setState((s) => ({ ...s, events: [] }));
export const exportTrace = () => JSON.stringify(getState().events ?? [], null, 2);

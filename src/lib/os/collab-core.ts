// Pure rules for staff conversations (no I/O, so they're easy to test).
import type { AgentId } from "./agents";
import type { Thread } from "./store";

export const MAX_TURNS = 16; // hard stop; leaves room for handoffs, a focused follow-up, and finalization
export const DONE = "[DONE]";

export function teamConversationMode(text: string): "social" | "activity" | null {
  const group = /\b(?:team|everyone|you all|all of you|all agents|each other|together)\b/i.test(
    text,
  );
  const game = /\b(?:game|games|challenge|competition|contest|compete|trivia)\b/i.test(text);
  const activity =
    /\b(?:play|start|host|do|pick|choose|try)\b.{0,50}\b(?:activity|activities)\b|\b(?:activity|activities)\b.{0,50}\b(?:together|each other)\b/i.test(
      text,
    );
  if (
    (game && (group || /\b(?:play|start|host|run|have|compete|versus|vs|let'?s)\b/i.test(text))) ||
    (group && activity)
  )
    return "activity";
  if (
    group &&
    /\b(?:chat|talk|hang(?:ing)? out|catch up|how are you|what'?s up|what'?s new|what are you up to|for fun|just chat|jokes?)\b/i.test(
      text,
    )
  )
    return "social";
  return null;
}

export function isTeamStatusRequest(text: string): boolean {
  return (
    /\b(?:status|progress|updates?)\b/i.test(text) &&
    /\b(?:everyone|all(?:\s+of)?\s+(?:the\s+)?team|all agents|team|teammates)\b/i.test(text)
  );
}

export const isDone = (text: string) => text.includes(DONE);
export const stripDone = (text: string) => text.replaceAll(DONE, "").trim();

/** The first selected agent leads a user-started huddle; an agent-started handoff keeps its sender as lead. */
export function coordinatorFor(t: Thread): AgentId | null {
  if (t.starter !== "you" && t.participants.includes(t.starter)) return t.starter;
  return t.participants[0] ?? null;
}

/** Workers answer the coordinator once; only the coordinator can delegate or continue the huddle. */
export function nextSpeaker(t: Thread, askedTo?: AgentId): AgentId | null {
  const last = t.messages[t.messages.length - 1]?.from;
  const coordinator = coordinatorFor(t);
  if (!coordinator) return null;
  if (last === "you" || last === undefined) return coordinator;
  if (last === coordinator) {
    return askedTo && askedTo !== last && t.participants.includes(askedTo) ? askedTo : null;
  }
  return coordinator;
}

export function canFinish(t: Thread, speaker: AgentId, text: string, askedTo?: AgentId) {
  return speaker === coordinatorFor(t) && isDone(text) && !askedTo;
}

export function agentTurns(t: Thread) {
  return t.messages.filter((m) => m.from !== "you").length;
}

/** Reads "Stanley: do X" style assignments a coordinator wrote as prose instead of handoff blocks. */
export function parseProseAssignments(text: string, workers: { id: AgentId; name: string }[]) {
  const found = new Map<AgentId, string>();
  const add = (id: AgentId, task: string) =>
    found.set(id, found.has(id) ? `${found.get(id)}; ${task}` : task);
  for (const line of text.split("\n")) {
    const clean = line
      .replace(/[*_`]/g, "")
      .replace(/^\s*(?:[-•]|\d+[.)])\s*/, "")
      .trim();
    for (const w of workers) {
      const role = String.raw`(?:\([^)]*\)\s*)?`;
      const lead = new RegExp(
        String.raw`^@?${w.name}\b\s*${role}(?:[:\-–—]|will|should|to)\s*(.{12,})$`,
        "i",
      ).exec(clean);
      if (lead) {
        add(w.id, lead[1]!.trim());
        continue;
      }
      // "Competitor research: Cookie (web) will identify 10-15 competitors."
      const inline = new RegExp(
        String.raw`^(.{3,80}?):\s*${w.name}\b\s*${role}(?:will|should)\s+(.{8,})$`,
        "i",
      ).exec(clean);
      if (inline) add(w.id, `${inline[1]!.trim()}: ${inline[2]!.trim()}`);
    }
  }
  return found;
}

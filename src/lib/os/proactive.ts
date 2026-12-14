import type { AgentId } from "./agents";
import { AGENTS } from "./agents";

export const PROACTIVE_IDLE_MS = 5 * 60 * 1000;
export const PROACTIVE_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const NO_PROACTIVE_MESSAGE = "[NO_PROACTIVE_MESSAGE]";
const STORAGE_KEY = "agentic-os:proactive-attempts";

export type ProactiveChannel = "team" | `agent:${AgentId}`;

export function claimProactiveSlot(channel: ProactiveChannel, now = Date.now()) {
  if (typeof localStorage === "undefined") return false;
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    const lastAttempt = saved[channel];
    if (typeof lastAttempt === "number" && now - lastAttempt < PROACTIVE_COOLDOWN_MS) return false;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, [channel]: now }));
    return true;
  } catch {
    return false;
  }
}

export function nextTeamProactiveAgent(lastSpeaker: string | undefined, busy: AgentId[]) {
  const lastIndex = AGENTS.findIndex((agent) => agent.id === lastSpeaker);
  for (let offset = 1; offset <= AGENTS.length; offset++) {
    const candidate = AGENTS[(lastIndex + offset + AGENTS.length) % AGENTS.length];
    if (candidate && !busy.includes(candidate.id)) return candidate.id;
  }
  return null;
}

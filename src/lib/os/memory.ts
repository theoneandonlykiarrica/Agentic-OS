import { getAgent, type AgentId } from "./agents";
import type { State } from "./store";

type HistoryEntry = {
  speaker: string;
  role: "user" | "assistant";
  content: string;
  at: number;
};

type ConversationSource = {
  id: string;
  label: string;
  entries: HistoryEntry[];
};

const MAX_MEMORY_CHARS = 5000;
const MAX_MEMORY_ITEMS = 6;
const MAX_ENTRY_CHARS = 700;
const STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "and",
  "are",
  "can",
  "did",
  "does",
  "for",
  "from",
  "have",
  "help",
  "how",
  "into",
  "just",
  "me",
  "my",
  "please",
  "tell",
  "that",
  "the",
  "then",
  "this",
  "what",
  "when",
  "where",
  "with",
  "you",
  "your",
]);

function words(text: string) {
  return text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
}

function clean(text: string) {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > MAX_ENTRY_CHARS
    ? `${normalized.slice(0, MAX_ENTRY_CHARS - 1)}…`
    : normalized;
}

function sourcesFromState(
  state: Pick<State, "chats" | "teamChat" | "teamChatSessions" | "threads">,
  currentAgent: AgentId,
): ConversationSource[] {
  const sources: ConversationSource[] = [];

  for (const [agentId, messages] of Object.entries(state.chats)) {
    if (!messages?.length) continue;
    const agent = getAgent(agentId);
    if (!agent) continue;
    const end = agentId === currentAgent ? Math.max(0, messages.length - 30) : messages.length;
    sources.push({
      id: `agent:${agentId}`,
      label: `${agent.name}'s chat`,
      entries: messages.slice(0, end).map((message) => ({
        speaker: message.role === "user" ? "You" : agent.name,
        role: message.role,
        content: message.content,
        at: message.at,
      })),
    });
  }

  const teamEntries = (messages: typeof state.teamChat): HistoryEntry[] =>
    messages.map((message) => ({
      speaker: message.from === "you" ? "You" : (getAgent(message.from)?.name ?? message.from),
      role: message.from === "you" ? "user" : "assistant",
      content: message.content,
      at: message.at,
    }));

  if (state.teamChat.length) {
    sources.push({
      id: "team:active",
      label: "Team chat",
      entries: teamEntries(state.teamChat),
    });
  }
  for (const session of state.teamChatSessions) {
    if (session.messages.length) {
      sources.push({
        id: `team:${session.id}`,
        label: "Past team chat",
        entries: teamEntries(session.messages),
      });
    }
  }
  for (const thread of state.threads) {
    if (!thread.messages.length) continue;
    sources.push({
      id: `thread:${thread.id}`,
      label: `Staff conversation "${thread.title}"`,
      entries: thread.messages.map((message) => ({
        speaker: message.from === "you" ? "You" : (getAgent(message.from)?.name ?? message.from),
        role: message.from === "you" ? "user" : "assistant",
        content: message.content,
        at: message.at,
      })),
    });
  }

  return sources;
}

/** Retrieves a few relevant, bounded excerpts from saved conversations shared across agents. */
export function buildSharedConversationMemory(
  state: Pick<State, "chats" | "teamChat" | "teamChatSessions" | "threads">,
  currentAgent: AgentId,
  currentText: string,
) {
  const queryTerms = new Set(words(currentText).filter((word) => !STOP_WORDS.has(word)));
  const candidates: {
    key: string;
    at: number;
    score: number;
    text: string;
  }[] = [];

  for (const source of sourcesFromState(state, currentAgent)) {
    for (let index = 0; index < source.entries.length; index++) {
      const entry = source.entries[index]!;
      if (!entry.content.trim()) continue;
      if (
        index === source.entries.length - 1 &&
        entry.role === "user" &&
        entry.content.trim() === currentText.trim()
      )
        continue;

      const start = entry.role === "user" ? index : index > 0 ? index - 1 : index;
      const first = source.entries[start]!;
      const second =
        first.role === "user" && source.entries[start + 1]?.role === "assistant"
          ? source.entries[start + 1]
          : undefined;
      const excerpt = [first, second]
        .filter((message): message is HistoryEntry => message !== undefined)
        .map((message) => `${message.speaker}: ${clean(message.content)}`)
        .join("\n");
      const excerptTerms = new Set(words(excerpt));
      const score = [...queryTerms].filter((word) => excerptTerms.has(word)).length;
      candidates.push({
        key: `${source.id}:${start}`,
        at: second?.at ?? first.at,
        score,
        text: `${source.label}\n${excerpt}`,
      });
    }
  }

  const unique = [...new Map(candidates.map((candidate) => [candidate.key, candidate])).values()];
  const relevant = unique.filter((candidate) => candidate.score > 0);
  const selected = (relevant.length ? relevant : unique)
    .sort((a, b) => b.score - a.score || b.at - a.at)
    .slice(0, MAX_MEMORY_ITEMS)
    .sort((a, b) => a.at - b.at);

  let memory = "";
  for (const item of selected) {
    const next = `${memory ? "\n\n" : ""}${item.text}`;
    if (memory.length + next.length > MAX_MEMORY_CHARS) {
      const remaining = MAX_MEMORY_CHARS - memory.length;
      if (remaining > 0) memory += next.slice(0, remaining);
      break;
    }
    memory += next;
  }
  return memory;
}

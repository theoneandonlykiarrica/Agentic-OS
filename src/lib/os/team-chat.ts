import type { AgentId } from "./agents";

export const TEAM_CHAT_IDLE_MS = 5 * 60 * 1000;

export interface TeamMessage {
  id: string;
  from: AgentId | "you";
  content: string;
  at: number;
  replyTo?: string;
}

export interface TeamChatSession {
  id: string;
  messages: TeamMessage[];
  startedAt: number;
  lastActivityAt: number;
  closedAt: number;
}

export interface TeamChatState {
  teamChat: TeamMessage[];
  teamChatSessions: TeamChatSession[];
  teamChatSessionId: string | null;
  teamChatSessionStartedAt: number | null;
}

export function archiveIdleTeamChatState(state: TeamChatState, now: number): TeamChatState | null {
  const last = state.teamChat.at(-1);
  if (!last || now - last.at < TEAM_CHAT_IDLE_MS) return null;

  return {
    teamChat: [],
    teamChatSessions: [
      ...state.teamChatSessions,
      {
        id: state.teamChatSessionId ?? state.teamChat[0]!.id,
        messages: state.teamChat,
        startedAt: state.teamChatSessionStartedAt ?? state.teamChat[0]!.at,
        lastActivityAt: last.at,
        closedAt: last.at + TEAM_CHAT_IDLE_MS,
      },
    ],
    teamChatSessionId: null,
    teamChatSessionStartedAt: null,
  };
}

export function appendTeamMessage(state: TeamChatState, message: TeamMessage): TeamChatState {
  const rotated = archiveIdleTeamChatState(state, message.at) ?? state;
  return {
    ...rotated,
    teamChat: [...rotated.teamChat, message],
    teamChatSessionId: rotated.teamChatSessionId ?? message.id,
    teamChatSessionStartedAt: rotated.teamChatSessionStartedAt ?? message.at,
  };
}

export function promptBeforeReply(messages: TeamMessage[], replyIndex: number) {
  const replyTo = messages[replyIndex]?.replyTo;
  if (replyTo) {
    return (
      messages.find((message) => message.id === replyTo && message.from === "you")?.content ?? ""
    );
  }
  for (let index = replyIndex - 1; index >= 0; index--) {
    if (messages[index]?.from === "you") return messages[index]!.content;
  }
  return "";
}

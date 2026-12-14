import {
  TEAM_CHAT_IDLE_MS,
  appendTeamMessage,
  archiveIdleTeamChatState,
  promptBeforeReply,
  type TeamChatState,
  type TeamMessage,
} from "./team-chat";

const message = (id: string, at: number): TeamMessage => ({
  id,
  from: "you",
  content: id,
  at,
});

const state: TeamChatState = {
  teamChat: [message("first", 1000)],
  teamChatSessions: [],
  teamChatSessionId: "session-1",
  teamChatSessionStartedAt: 1000,
};

test("keeps the active team chat open until five full idle minutes pass", () => {
  expect(archiveIdleTeamChatState(state, 1000 + TEAM_CHAT_IDLE_MS - 1)).toBeNull();
  expect(archiveIdleTeamChatState(state, 1000 + TEAM_CHAT_IDLE_MS)?.teamChat).toEqual([]);
});

test("archives an idle chat and starts a fresh session on the next message", () => {
  const next = appendTeamMessage(state, message("next", 1000 + TEAM_CHAT_IDLE_MS));
  expect(next.teamChat).toEqual([message("next", 1000 + TEAM_CHAT_IDLE_MS)]);
  expect(next.teamChatSessions).toHaveLength(1);
  expect(next.teamChatSessions[0]).toMatchObject({
    id: "session-1",
    startedAt: 1000,
    lastActivityAt: 1000,
    closedAt: 1000 + TEAM_CHAT_IDLE_MS,
  });
  expect(next.teamChatSessionId).toBe("next");
});

test("each new message extends the current session's activity window", () => {
  const next = appendTeamMessage(state, message("reply", 2000));
  expect(archiveIdleTeamChatState(next, 2000 + TEAM_CHAT_IDLE_MS - 1)).toBeNull();
  expect(next.teamChat).toHaveLength(2);
});

test("private follow-up context uses the latest user prompt before an agent reply", () => {
  const messages = [
    message("opening", 1000),
    { ...message("kelly-reply", 2000), from: "Kelly" as const },
    { ...message("follow-up", 3000), from: "you" as const },
    { ...message("cookie-reply", 4000), from: "Cookie" as const },
  ];
  expect(promptBeforeReply(messages, 3)).toBe("follow-up");
});

test("private follow-up context follows the original prompt when replies arrive out of order", () => {
  const messages = [
    message("first-question", 1000),
    { ...message("second-question", 2000), from: "you" as const },
    { ...message("late-reply", 3000), from: "Kelly" as const, replyTo: "first-question" },
  ];
  expect(promptBeforeReply(messages, 2)).toBe("first-question");
});

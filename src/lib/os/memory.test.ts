import { buildSharedConversationMemory } from "./memory";
import type { State } from "./store";

const emptyHistory = {
  chats: {},
  teamChat: [],
  teamChatSessions: [],
  threads: [],
} as Pick<State, "chats" | "teamChat" | "teamChatSessions" | "threads">;

test("retrieves a relevant conversation from another agent's saved chat", () => {
  const state = {
    ...emptyHistory,
    chats: {
      Kelly: [
        {
          id: "u",
          role: "user" as const,
          content: "We chose SQLite for the offline cache.",
          at: 1,
        },
        {
          id: "a",
          role: "assistant" as const,
          content: "I'll use SQLite for local persistence.",
          at: 2,
        },
      ],
    },
  };

  const memory = buildSharedConversationMemory(
    state,
    "Cookie",
    "What did we decide for the offline cache?",
  );
  expect(memory).toContain("Kelly's chat");
  expect(memory).toContain("We chose SQLite");
  expect(memory).toContain("I'll use SQLite");
});

test("does not duplicate the current agent's recent context already sent in chat history", () => {
  const state = {
    ...emptyHistory,
    chats: {
      Kelly: [
        { id: "u", role: "user" as const, content: "my recent question", at: 1 },
        { id: "a", role: "assistant" as const, content: "my recent answer", at: 2 },
      ],
    },
  };

  expect(buildSharedConversationMemory(state, "Kelly", "new question")).toBe("");
});

test("limits the amount of saved conversation inserted into prompts", () => {
  const longText = "architecture decision ".repeat(100);
  const state = {
    ...emptyHistory,
    chats: {
      Kelly: Array.from({ length: 60 }, (_, index) => ({
        id: String(index),
        role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
        content: longText,
        at: index,
      })),
    },
  };

  expect(
    buildSharedConversationMemory(state, "Cookie", "architecture decision").length,
  ).toBeLessThanOrEqual(5000);
});

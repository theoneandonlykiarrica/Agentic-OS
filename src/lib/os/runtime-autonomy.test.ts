import { vi } from "vitest";

const { streamChat, execute, startThread } = vi.hoisted(() => ({
  streamChat: vi.fn(),
  execute: vi.fn(),
  startThread: vi.fn(),
}));

vi.mock("./llm", () => ({
  modelForAgent: (_settings: unknown, agent: string) => `model-${agent}`,
  streamChat,
}));
vi.mock("./executors", () => ({ execute }));
vi.mock("./collab", () => ({ startThread }));

import { ask } from "./runtime";
import { getState, setState } from "./store";

const originalState = structuredClone(getState());

beforeEach(() => {
  setState(() => structuredClone(originalState));
  streamChat.mockReset();
  execute.mockReset();
  startThread.mockReset();
  setState((state) => ({
    ...state,
    settings: { ...state.settings, autoRead: false, autonomousResearch: true },
  }));
});

test("public research runs automatically and Notion publishing waits until research is complete", async () => {
  streamChat
    .mockResolvedValueOnce(
      'I will research this first.\n```action\n{"type":"web_search","summary":"Search caregiving apps","params":{"query":"caregiving coordination app research"}}\n```\n```action\n{"type":"notion_create_page","summary":"Publish research","params":{"title":"Research","body":"Draft"}}\n```',
    )
    .mockResolvedValueOnce(
      'The research is ready.\n```action\n{"type":"notion_create_page","summary":"Publish final report","params":{"title":"Porchlight research","body":"Sources and findings"}}\n```',
    );
  execute
    .mockResolvedValueOnce({ ok: true, result: "Source: https://example.com/research" })
    .mockResolvedValueOnce({ ok: true, result: "Notion page created." });

  const reply = await ask(
    "Cookie",
    "Research caregiving apps and publish the final report in Notion.",
  );

  expect(reply.content).toContain("Notion page created.");
  expect(streamChat).toHaveBeenCalledTimes(2);
  expect(execute.mock.calls.map(([action]) => action.type)).toEqual([
    "web_search",
    "notion_create_page",
  ]);
  expect(execute.mock.calls[1]?.[0].params.parentId).toBe(originalState.notionAgentPages.Cookie);
  expect(getState().approvals).toEqual([]);
});

test("unrelated write actions remain in Approvals in autonomous research mode", async () => {
  streamChat.mockResolvedValueOnce(
    'I can send that.\n```action\n{"type":"send_email","summary":"Send email","params":{"to":"person@example.com","subject":"Hello","body":"Hello"}}\n```',
  );

  await ask("Keisha", "Send an email to the caregiver.");

  expect(execute).not.toHaveBeenCalled();
  expect(getState().approvals).toMatchObject([{ type: "send_email", status: "pending" }]);
});

test("turning autonomous research off restores approval for Notion page creation", async () => {
  setState((state) => ({
    ...state,
    settings: { ...state.settings, autonomousResearch: false, autoRead: false },
  }));
  streamChat.mockResolvedValueOnce(
    'Here is the page.\n```action\n{"type":"notion_create_page","summary":"Create report","params":{"title":"Report","body":"Findings"}}\n```',
  );

  await ask("Cookie", "Create a Notion report.");

  expect(execute).not.toHaveBeenCalled();
  expect(getState().approvals).toMatchObject([{ type: "notion_create_page", status: "pending" }]);
});

test("autonomous publishing uses only a configured Notion destination", async () => {
  setState((state) => ({
    ...state,
    notionAgentPages: {},
    settings: { ...state.settings, notionParentId: "" },
  }));
  streamChat.mockResolvedValueOnce(
    'Here is the page.\n```action\n{"type":"notion_create_page","summary":"Create report","params":{"parentId":"model-selected-page","title":"Report","body":"Findings"}}\n```',
  );

  const reply = await ask("Cookie", "Create a Notion report.");

  expect(execute).not.toHaveBeenCalled();
  expect(getState().approvals).toEqual([]);
  expect(reply.content).toContain("no destination is configured");
});

test("proactive chats may research publicly but never publish or create work", async () => {
  setState((state) => ({
    ...state,
    settings: { ...state.settings, autonomousResearch: false, autoRead: false },
  }));
  streamChat
    .mockResolvedValueOnce(
      'A useful Porchlight question is whether caregiver handoffs are reducing missed updates.\n```action\n{"type":"web_search","summary":"Find public research","params":{"query":"caregiver handoff coordination research"}}\n```\n```action\n{"type":"notion_create_page","summary":"Publish research","params":{"title":"Research","body":"Finding"}}\n```\n```note\n{"title":"Unexpected note","body":"Not requested"}\n```\n```plan\n{"goal":"Unexpected task","steps":["Create a task"]}\n```\n```project\n{"name":"Porchlight","status":"active","summary":"Invented progress","stack":"unknown","next":[]}\n```',
    )
    .mockResolvedValueOnce("Recent research suggests the handoff question is worth discussing.");
  execute.mockResolvedValueOnce({
    ok: true,
    result: "A public source supports investigating handoff quality.",
  });

  const reply = await ask("Cookie", "Proactive check-in", { from: "Team", proactive: true });

  expect(reply.content).toContain("worth discussing");
  expect(streamChat).toHaveBeenCalledTimes(2);
  expect(streamChat.mock.calls[0]?.[0].system).toContain("PROACTIVE IDLE CHECK-IN");
  expect(execute.mock.calls.map(([action]) => action.type)).toEqual(["web_search"]);
  expect(getState().approvals).toEqual([]);
  expect(getState().notes).toEqual(originalState.notes);
  expect(getState().tasks).toEqual(originalState.tasks);
  expect(getState().projects).toEqual(originalState.projects);
});

test("proactive checks that have nothing useful to say do not create an empty chat turn", async () => {
  streamChat.mockResolvedValueOnce("[NO_PROACTIVE_MESSAGE]");

  const reply = await ask("Cookie", "Proactive check-in", { proactive: true });

  expect(reply.content).toBe("");
  expect(getState().chats.Cookie).toEqual(originalState.chats.Cookie);
});

test("actionable plans create a parent task and dependency-ordered subtasks", async () => {
  streamChat.mockResolvedValueOnce(
    'I will break this into steps.\n```plan\n{"goal":"Compare two care tools","steps":["Find public sources","Summarize differences"],"acceptanceCriteria":["A comparison with sourced findings is available"],"constraints":["Use public sources only"],"deliverable":"A concise comparison"}\n```',
  );

  await ask("Cookie", "Compare two care tools and show me the evidence.");

  expect(getState().tasks).toHaveLength(3);
  const parent = getState().tasks.find((task) => !task.parentId);
  const children = getState().tasks.filter((task) => task.parentId === parent?.id);
  expect(parent).toMatchObject({
    title: "Compare two care tools",
    status: "queued",
    executionEnabled: true,
    acceptanceCriteria: ["A comparison with sourced findings is available", "Produce the requested deliverable: A concise comparison"],
    constraints: ["Use public sources only"],
    deliverable: "A concise comparison",
  });
  expect(children[1]?.dependsOn).toEqual([children[0]?.id]);
});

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
import { getState, setState, type Task } from "./store";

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
      'The research is ready.\n```action\n{"type":"notion_create_page","summary":"Publish final report","params":{"title":"Porchlight research","body":"Findings: CareZone, Caring Village and Lotsa Helping Hands lead caregiver coordination. CareZone focuses on medication lists, Caring Village on shared calendars and Lotsa on volunteer scheduling. Sources: https://example.com/research and https://example.com/reviews."}}\n```',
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
    'Here is the page.\n```action\n{"type":"notion_create_page","summary":"Create report","params":{"parentId":"model-selected-page","title":"Report","body":"Findings: CareZone, Caring Village and Lotsa Helping Hands lead caregiver coordination. CareZone focuses on medication lists, Caring Village on shared calendars and Lotsa on volunteer scheduling. Sources: https://example.com/research and https://example.com/reviews."}}\n```',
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
    acceptanceCriteria: [
      "A comparison with sourced findings is available",
      "Produce the requested deliverable: A concise comparison",
    ],
    constraints: ["Use public sources only"],
    deliverable: "A concise comparison",
  });
  expect(children[1]?.dependsOn).toEqual([children[0]?.id]);
});

const REPORT =
  "CareZone, Caring Village and Lotsa Helping Hands lead caregiver coordination. CareZone focuses on medication lists, Caring Village on shared calendars and Lotsa on volunteer scheduling. Sources: https://example.com/a and https://example.com/b.";
const notionBlock = (body: string) =>
  `\`\`\`action\n${JSON.stringify({ type: "notion_create_page", summary: "Publish report", params: { title: "Apps", body } })}\n\`\`\``;

test("a placeholder Notion body is rejected, the agent is asked for the full report, and one page is published", async () => {
  streamChat
    .mockResolvedValueOnce(`Done.\n${notionBlock("This page will contain a report.")}`)
    .mockResolvedValueOnce(`Here is the full report.\n${notionBlock(REPORT)}`);
  execute.mockResolvedValueOnce({ ok: true, result: "Created Notion page https://notion.so/p1." });

  const reply = await ask("Cookie", "Research caregiver apps and publish a Notion report.");

  expect(execute).toHaveBeenCalledTimes(1);
  expect(execute.mock.calls[0]?.[0].params.body).toBe(REPORT);
  expect(streamChat.mock.calls[1]?.[0].history.at(-1).content).toContain("Notion page NOT created");
  expect(reply.content).toContain("https://notion.so/p1");
  const kinds = getState().events.map((e) => `${e.kind}:${e.message.split(" ")[0]}`);
  expect(kinds).toEqual(
    expect.arrayContaining(["notion:Rejected", "continue:Asked", "notion:Published"]),
  );
});

test("a reply that promises a lookup without an action block gets one continuation nudge", async () => {
  streamChat
    .mockResolvedValueOnce(
      'Searching.\n```action\n{"type":"web_search","summary":"Search apps","params":{"query":"caregiver apps"}}\n```',
    )
    .mockResolvedValueOnce("Let me perform a web search for each app.")
    .mockResolvedValueOnce(REPORT);
  execute.mockResolvedValueOnce({ ok: true, result: "Results: CareZone, Lotsa" });

  const reply = await ask("Cookie", "Compare caregiver apps.");

  expect(streamChat).toHaveBeenCalledTimes(3);
  expect(streamChat.mock.calls[2]?.[0].history.at(-1).content).toContain(
    "did not emit an action block",
  );
  expect(reply.content).toBe(REPORT);
  expect(getState().events.some((e) => e.kind === "continue")).toBe(true);
});

test("intermediate task steps cannot publish to Notion and the assignment survives tool hops", async () => {
  const parent: Task = {
    id: "p",
    title: "Goal",
    agent: "Cookie",
    done: false,
    status: "executing",
    acceptanceCriteria: ["x"],
    at: 1,
  };
  const step1: Task = {
    id: "s1",
    title: "Step 1",
    agent: "Cookie",
    done: false,
    status: "executing",
    parentId: "p",
    acceptanceCriteria: ["x"],
    at: 2,
  };
  const step2: Task = { ...step1, id: "s2", title: "Step 2", status: "queued", at: 3 };
  setState((s) => ({ ...s, tasks: [parent, step1, step2] }));
  streamChat
    .mockResolvedValueOnce(
      'Searching.\n```action\n{"type":"web_search","summary":"Search apps","params":{"query":"caregiver apps"}}\n```',
    )
    .mockResolvedValueOnce(`${REPORT}\n${notionBlock(REPORT)}`);
  execute.mockResolvedValueOnce({ ok: true, result: "Results: CareZone, Lotsa" });
  const transcript: string[] = [];

  const reply = await ask("Cookie", "ASSIGNMENT: step 1", {
    from: "Task Manager",
    taskExecution: true,
    taskId: "s1",
    transcript,
  });

  expect(execute.mock.calls.map(([a]) => a.type)).toEqual(["web_search"]);
  expect(reply.content).toContain("reserved for the final step");
  const secondHistory = streamChat.mock.calls[1]?.[0].history.map(
    (m: { content: string }) => m.content,
  );
  expect(secondHistory.some((c: string) => c.includes("ASSIGNMENT: step 1"))).toBe(true);
  expect(transcript.join("\n")).toContain("Results: CareZone, Lotsa");
  expect(
    getState().events.some((e) => e.kind === "notion" && e.message.startsWith("Skipped")),
  ).toBe(true);
});

test("lookups past the per-turn limit are skipped instead of waiting in Approvals", async () => {
  const search =
    'Checking more sources.\n```action\n{"type":"web_search","summary":"Search caregiving apps","params":{"query":"caregiving coordination apps"}}\n```';
  streamChat.mockResolvedValue(search);
  execute.mockResolvedValue({ ok: true, result: "Source: https://example.com/research" });

  const reply = await ask("Cookie", "Research caregiving apps.");

  expect(execute).toHaveBeenCalledTimes(3);
  expect(getState().approvals).toEqual([]);
  expect(reply.content).toContain("Lookup limit reached");
});

test("low-risk workspace writes run without approval while sending email still waits", async () => {
  streamChat.mockResolvedValueOnce(
    'Saved and drafted.\n```action\n{"type":"save_note","summary":"Save findings","params":{"title":"Findings","body":"CareZone leads."}}\n```\n```action\n{"type":"send_email","summary":"Email the caregiver","params":{"to":"person@example.com","subject":"Hi","body":"Hi"}}\n```',
  );
  execute.mockResolvedValue({ ok: true, result: "Saved to workspace." });

  const reply = await ask("Keisha", "Save the findings and email the caregiver.");

  expect(execute.mock.calls.map(([action]) => action.type)).toEqual(["save_note"]);
  expect(reply.content).toContain("Saved to workspace.");
  expect(getState().approvals).toMatchObject([{ type: "send_email", status: "pending" }]);
});

test("web searches run without approval even when autonomy settings are off", async () => {
  setState((state) => ({
    ...state,
    settings: { ...state.settings, autonomousResearch: false, autoRead: false },
  }));
  streamChat
    .mockResolvedValueOnce(
      'Searching.\n```action\n{"type":"web_search","summary":"Search apps","params":{"query":"caregiving apps"}}\n```',
    )
    .mockResolvedValueOnce("CareZone and Lotsa Helping Hands are the main options.");
  execute.mockResolvedValue({ ok: true, result: "Source: https://example.com/apps" });

  await ask("Cookie", "Research caregiving apps.");

  expect(execute.mock.calls.map(([action]) => action.type)).toEqual(["web_search"]);
  expect(getState().approvals).toEqual([]);
});

test("an action block with unrecoverable JSON gets one request to resend it", async () => {
  streamChat
    .mockResolvedValueOnce('Publishing.\n```action\n{"type":"web_search","params":{"query":\n```')
    .mockResolvedValueOnce("CareZone and Lotsa Helping Hands lead the category.");

  await ask("Cookie", "Research caregiving apps.");

  expect(streamChat).toHaveBeenCalledTimes(2);
  expect(String(streamChat.mock.calls[1]?.[0].history.at(-1)?.content)).toContain("not valid JSON");
});

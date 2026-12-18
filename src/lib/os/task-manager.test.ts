import { vi } from "vitest";

const { ask, streamChat, publishTaskReport } = vi.hoisted(() => ({
  ask: vi.fn(),
  streamChat: vi.fn(),
  publishTaskReport: vi.fn(),
}));

vi.mock("./runtime", () => ({
  TOOL_PREFIX: "[tool result]",
  ask,
  publishTaskReport,
  registerTaskRunner: vi.fn(),
}));
vi.mock("./llm", () => ({
  modelForAgent: () => "local-model",
  modelForChecker: () => "local-model",
  streamChat,
}));

import { getState, setState, type Task } from "./store";
import { reportTitle, runTask } from "./task-manager";

const originalState = structuredClone(getState());
const assignment: Task = {
  id: "assignment",
  title: "Research the topic",
  objective: "Research the topic",
  agent: "Cookie",
  done: false,
  status: "queued",
  executionEnabled: true,
  acceptanceCriteria: ["Include two sourced findings"],
  at: 1,
};

const evaluation = (decision: string, evidence: string, pass = true) =>
  JSON.stringify({
    decision,
    checks: [{ criterion: assignment.acceptanceCriteria![0], pass, evidence }],
    feedback: "Add direct evidence for the criteria.",
  });

beforeEach(() => {
  setState(() => ({
    ...structuredClone(originalState),
    tasks: [structuredClone(assignment)],
    approvals: [],
  }));
  ask.mockReset();
  streamChat.mockReset();
  publishTaskReport.mockReset().mockResolvedValue(false);
});

test("continues after an unsuccessful evaluation and completes only with exact evidence", async () => {
  ask
    .mockResolvedValueOnce({
      id: "reply-1",
      role: "assistant",
      content: "I completed the research.",
      at: 1,
    })
    .mockResolvedValueOnce({
      id: "reply-2",
      role: "assistant",
      content:
        "Finding A: public source https://example.com/a. Finding B: public source https://example.com/b.",
      at: 2,
    });
  streamChat
    .mockResolvedValueOnce(evaluation("continue", "not present in the work"))
    .mockResolvedValueOnce(
      evaluation("complete", "Finding A: public source https://example.com/a."),
    );

  const status = await runTask(assignment.id);

  expect(status).toBe("completed");
  expect(ask).toHaveBeenCalledTimes(2);
  expect(getState().tasks[0]).toMatchObject({ status: "completed", done: true, attempts: 2 });
  expect(ask.mock.calls[0]?.[2]).toMatchObject({ taskExecution: true, from: "Task Manager" });
  const chat = getState().chats.Cookie?.map((m) => m.content) ?? [];
  expect(chat.some((c) => c.startsWith('Started working on "Research the topic"'))).toBe(true);
  expect(chat.some((c) => c.startsWith('Finished "Research the topic"'))).toBe(true);
  const events = getState().events.map((e) => e.message);
  expect(events).toEqual(
    expect.arrayContaining([
      '"Research the topic" evaluating → completed',
      expect.stringMatching(/"Research the topic" not passed: 0\/1/),
      expect.stringMatching(/"Research the topic" passed: 1\/1/),
    ]),
  );
});

test("blocks at a newly requested approval instead of evaluating or completing", async () => {
  ask.mockImplementation(async () => {
    setState((state) => ({
      ...state,
      approvals: [
        {
          id: "approval-1",
          agent: "Cookie",
          taskId: "assignment",
          type: "send_email",
          summary: "Send the report",
          params: {},
          status: "pending",
          at: 2,
        },
      ],
    }));
    return { id: "reply", role: "assistant", content: "I can send the report.", at: 1 };
  });

  const status = await runTask(assignment.id);

  expect(status).toBe("blocked");
  expect(streamChat).not.toHaveBeenCalled();
  expect(getState().tasks[0]).toMatchObject({
    status: "blocked",
    done: false,
    error: "Waiting for your approval: Send the report",
  });
});

test("a Notion deliverable step is not completed until a page is actually published", async () => {
  setState((state) => ({
    ...state,
    tasks: [
      {
        ...structuredClone(assignment),
        title: "Publish report to Notion",
        objective: "Publish report to Notion",
      },
    ],
  }));
  ask.mockResolvedValue({
    id: "reply",
    role: "assistant",
    content: "Finding A: public source https://example.com/a. I'll create the Notion page next.",
    at: 1,
  });
  streamChat.mockResolvedValue(
    evaluation("complete", "Finding A: public source https://example.com/a."),
  );

  const status = await runTask("assignment");

  expect(status).toBe("failed");
  expect(getState().tasks[0]?.error).toContain("No Notion page was created");
  expect(ask.mock.calls.at(-1)?.[1]).toContain("No Notion page was created");
});

test("a verified Notion report written in prose is published from the findings", async () => {
  setState((state) => ({
    ...state,
    tasks: [{ ...structuredClone(assignment), title: "Publish report to Notion" }],
  }));
  publishTaskReport.mockImplementation(async (_agent, taskId: string) => {
    setState((s) => ({
      ...s,
      tasks: s.tasks.map((t) =>
        t.id === taskId ? { ...t, deliverableUrl: "https://notion.so/x" } : t,
      ),
    }));
    return true;
  });
  ask.mockResolvedValue({
    id: "reply",
    role: "assistant",
    content:
      'Finding A: CareZone shares calendars. https://example.com/a\n\nWhat would you like to do next?\n\n```action\n{"type":"notion_create_page","params":{"title":"R","body":"cut',
    at: 1,
  });
  streamChat.mockResolvedValue(evaluation("complete", "Finding A: CareZone shares calendars."));

  const status = await runTask("assignment");

  expect(status).toBe("completed");
  const [, , title, body] = publishTaskReport.mock.calls[0]!;
  expect(title).toBe("Report");
  expect(body).toContain("Finding A: CareZone shares calendars.");
  expect(body).toContain("- https://example.com/a");
  expect(body).not.toContain("notion_create_page");
  expect(body).not.toContain("What would you like");
  expect(streamChat.mock.calls[0]![0].history[0].content).toContain(
    "the app publishes the report text",
  );
});

test("an evaluator reply that is not valid JSON is asked for again instead of failing the task", async () => {
  ask.mockResolvedValue({
    id: "reply",
    role: "assistant",
    content: "Finding A: public source https://example.com/a.",
    at: 1,
  });
  streamChat
    .mockResolvedValueOnce('{"decision":"complete","checks":[{"criterion":"x","evidence":"cut')
    .mockResolvedValueOnce(
      evaluation("complete", "Finding A: public source https://example.com/a."),
    );

  expect(await runTask("assignment")).toBe("completed");
  expect(streamChat).toHaveBeenCalledTimes(2);
});

test("a step is retried when the evaluator never returns valid JSON", async () => {
  ask.mockResolvedValue({
    id: "reply",
    role: "assistant",
    content: "Finding A: public source https://example.com/a.",
    at: 1,
  });
  streamChat
    .mockResolvedValueOnce("not json")
    .mockResolvedValueOnce("not json")
    .mockResolvedValueOnce("not json")
    .mockResolvedValueOnce(
      evaluation("complete", "Finding A: public source https://example.com/a."),
    );

  expect(await runTask("assignment")).toBe("completed");
  expect(ask).toHaveBeenCalledTimes(2);
});

test("report titles drop the publishing instruction", () => {
  expect(
    reportTitle("Publish a comparison report of the top 3 caregiver coordination apps to Notion"),
  ).toBe("Comparison report of the top 3 caregiver coordination apps");
  expect(reportTitle("Research and publish caregiver app findings in Notion")).toBe(
    "Caregiver app findings",
  );
  expect(reportTitle("Caregiver apps")).toBe("Caregiver apps");
});

import { vi } from "vitest";

const { streamChat, execute } = vi.hoisted(() => ({
  streamChat: vi.fn(),
  execute: vi.fn(),
}));

vi.mock("./llm", () => ({
  modelForAgent: (_settings: unknown, agent: string) => `model-${agent}`,
  streamChat,
}));
vi.mock("./executors", () => ({ execute }));

import { deleteThread, joinThread, startThread } from "./collab";
import { getState, setState } from "./store";

const originalState = structuredClone(getState());

beforeEach(() => {
  setState(() => structuredClone(originalState));
  streamChat.mockReset();
  execute.mockReset();
  setState((state) => ({
    ...state,
    settings: { ...state.settings, autoRead: false, autonomousResearch: true },
  }));
});

test("a coordinator delegates, the worker researches, then only the final report is published", async () => {
  streamChat
    .mockResolvedValueOnce(
      'I will ask Kelly to review product claims.\n```handoff\n{"to":"kelly","message":"Review the Porchlight product claims for accuracy."}\n```',
    )
    .mockResolvedValueOnce(
      'I will verify the event claim.\n```action\n{"type":"web_search","summary":"Find a Ring source","params":{"query":"Ring event limitations"}}\n```\n```action\n{"type":"notion_create_page","summary":"Worker notes","params":{"title":"Worker notes","body":"intermediate"}}\n```',
    )
    .mockResolvedValueOnce("Ring events are context, not proof of arrival.")
    .mockResolvedValueOnce(
      'The review is complete.\n```action\n{"type":"notion_create_page","summary":"Publish final report","params":{"title":"Porchlight report","body":"Verified research"}}\n```\n[DONE]',
    );
  execute
    .mockResolvedValueOnce({ ok: true, result: "Source: https://example.com/ring" })
    .mockResolvedValueOnce({ ok: true, result: "Notion page created." });

  const threadId = startThread({
    title: "Porchlight product-claim review",
    starter: "you",
    participants: ["Cookie", "Kelly"],
    opening: "Assign a focused review and report back.",
  });

  await vi.waitFor(() => {
    expect(getState().threads.find((thread) => thread.id === threadId)?.status).toBe("done");
  });

  const thread = getState().threads.find((item) => item.id === threadId);
  expect(thread?.messages.map((message) => message.from)).toEqual([
    "you",
    "Cookie",
    "Kelly",
    "Cookie",
  ]);
  expect(thread?.messages[2]?.content).toContain("not proof of arrival");
  expect(thread?.messages[3]?.content).toContain("The review is complete.");
  expect(thread?.messages[3]?.content).toContain("Notion page created.");
  expect(thread?.messages[3]?.content).not.toContain("[DONE]");

  expect(streamChat).toHaveBeenCalledTimes(4);
  expect(streamChat.mock.calls[0]?.[0].system).toContain("You are Cookie");
  expect(streamChat.mock.calls[1]?.[0].system).toContain("You are Kelly");
  expect(streamChat.mock.calls[2]?.[0].system).toContain("You are Kelly");
  expect(streamChat.mock.calls[3]?.[0].system).toContain("You are Cookie");
  expect(execute.mock.calls.map(([action]) => action.type)).toEqual([
    "web_search",
    "notion_create_page",
  ]);
  expect(execute.mock.calls[1]?.[0].params.parentId).toBe(originalState.notionAgentPages.Cookie);
  expect(getState().approvals).toEqual([]);
});

test("a missing handoff triggers an automatic work assignment and finalization retry", async () => {
  streamChat
    .mockResolvedValueOnce("I will divide the work and ask the team to contribute.")
    .mockResolvedValueOnce("The product needs clear consent and privacy boundaries.")
    .mockResolvedValueOnce("I have the findings and will prepare the report.")
    .mockResolvedValueOnce(
      'The report is ready.\n```action\n{"type":"notion_create_page","summary":"Publish final report","params":{"title":"Porchlight report","body":"Findings: CareZone, Caring Village and Lotsa Helping Hands lead caregiver coordination. CareZone focuses on medication lists, Caring Village on shared calendars and Lotsa on volunteer scheduling. Sources: https://example.com/research and https://example.com/reviews."}}\n```\n[DONE]',
    );
  execute.mockResolvedValueOnce({ ok: true, result: "Notion page created." });

  const threadId = startThread({
    title: "Porchlight research",
    starter: "you",
    participants: ["Cookie", "Kelly"],
    opening: "Research Porchlight's market and publish one evidence-based report.",
  });

  await vi.waitFor(() => {
    expect(getState().threads.find((thread) => thread.id === threadId)?.status).toBe("done");
  });

  const thread = getState().threads.find((item) => item.id === threadId);
  expect(thread?.messages.map((message) => message.from)).toEqual([
    "you",
    "Cookie",
    "Kelly",
    "Cookie",
    "Cookie",
  ]);
  expect(streamChat).toHaveBeenCalledTimes(4);
  expect(streamChat.mock.calls[1]?.[0].system).toContain("AUTOMATIC WORK ASSIGNMENT");
  expect(streamChat.mock.calls[1]?.[0].system).toContain("privacy, consent, accessibility");
  expect(streamChat.mock.calls[3]?.[0].system).toContain("FINAL SYNTHESIS REQUIRED");
  expect(execute).toHaveBeenCalledTimes(1);
  expect(execute.mock.calls[0]?.[0].type).toBe("notion_create_page");
  expect(thread?.messages.at(-1)?.content).toContain("Notion page created.");
  expect(getState().approvals).toEqual([]);
});

test("team project status huddles gather evidence-based updates without proposing new work", async () => {
  streamChat
    .mockResolvedValueOnce("I'll collect the team's verified status updates.")
    .mockResolvedValueOnce(
      "I have no verifiable Porchlight update in the available project history.",
    )
    .mockResolvedValueOnce("The available history contains no verifiable project updates. [DONE]");

  const threadId = startThread({
    title: "Everyone finish status updates on Porchlight",
    starter: "you",
    participants: ["Cookie", "Kelly"],
    opening: "Everyone finish status updates on Porchlight",
  });

  await vi.waitFor(() => {
    expect(getState().threads.find((thread) => thread.id === threadId)?.status).toBe("done");
  });

  expect(streamChat).toHaveBeenCalledTimes(3);
  expect(streamChat.mock.calls[0]?.[0].system).toContain("TEAM PROJECT STATUS REQUEST");
  expect(streamChat.mock.calls[1]?.[0].system).toContain("AUTOMATIC WORK ASSIGNMENT");
  expect(streamChat.mock.calls[1]?.[0].system).toContain("Do not infer or invent work");
  expect(streamChat.mock.calls[2]?.[0].system).toContain("FINAL STATUS SYNTHESIS REQUIRED");
  expect(execute).not.toHaveBeenCalled();
  expect(getState().approvals).toEqual([]);
});

test("workers are instructed to read promising sources instead of stopping at search results", async () => {
  streamChat
    .mockResolvedValueOnce(
      '```handoff\n{"to":"kelly","message":"Read and compare the relevant safety sources."}\n```',
    )
    .mockResolvedValueOnce("I read two sources and found the claim needs stronger evidence.")
    .mockResolvedValueOnce("The synthesized findings include source-qualified conclusions. [DONE]");

  const threadId = startThread({
    title: "Source verification",
    starter: "you",
    participants: ["Cookie", "Kelly"],
    opening: "Verify the claim and explain it with sources.",
  });

  await vi.waitFor(() => {
    expect(getState().threads.find((thread) => thread.id === threadId)?.status).toBe("done");
  });

  expect(streamChat.mock.calls[1]?.[0].system).toContain("SOURCE DEPTH");
  expect(streamChat.mock.calls[1]?.[0].system).toContain("read_url");
});

test("a resumed huddle prioritizes a worker the user explicitly asked to revisit", async () => {
  const threadId = "resumed-porchlight";
  setState((state) => ({
    ...state,
    threads: [
      {
        id: threadId,
        title: "Porchlight research",
        starter: "you",
        participants: ["Cookie", "Kelly", "Keisha"],
        messages: [
          { id: "1", from: "you", content: "Research Porchlight.", at: 1 },
          { id: "2", from: "Cookie", content: "Initial assignment.", at: 2 },
          { id: "3", from: "Kelly", content: "Unverified caregiver summary.", at: 3 },
          {
            id: "4",
            from: "you",
            content:
              "Kelly's previous summary needs source verification. Have Kelly verify the caregiver findings before finalizing.",
            at: 4,
          },
        ],
        status: "done",
        at: 1,
      },
      ...state.threads,
    ],
  }));
  streamChat
    .mockResolvedValueOnce("I will continue the remaining research.")
    .mockResolvedValueOnce("The source verifies the caregiver finding.")
    .mockResolvedValueOnce("I will finish after the remaining teammate reports.")
    .mockResolvedValueOnce("The final research package is complete.")
    .mockResolvedValueOnce(
      'The report is ready.\n```action\n{"type":"notion_create_page","summary":"Publish final report","params":{"title":"Porchlight report","body":"Findings: CareZone, Caring Village and Lotsa Helping Hands lead caregiver coordination. CareZone focuses on medication lists, Caring Village on shared calendars and Lotsa on volunteer scheduling. Sources: https://example.com/research and https://example.com/reviews."}}\n```\n[DONE]',
    );
  execute.mockResolvedValueOnce({ ok: true, result: "Notion page created." });

  joinThread(threadId, "Continue and complete the research.");

  await vi.waitFor(() => {
    expect(getState().threads.find((thread) => thread.id === threadId)?.status).toBe("done");
  });

  const thread = getState().threads.find((item) => item.id === threadId);
  expect(streamChat.mock.calls[1]?.[0].system).toContain("You are Kelly");
  expect(streamChat.mock.calls[1]?.[0].system).toContain("AUTOMATIC WORK ASSIGNMENT");
  expect(thread?.messages.map((message) => message.from).slice(-5)).toEqual([
    "Cookie",
    "Kelly",
    "Cookie",
    "Keisha",
    "Cookie",
  ]);
  expect(execute).toHaveBeenCalledTimes(1);
});

test("deleting an active staff conversation aborts its model call and releases its agents", async () => {
  let resolveResponse: (response: string) => void = () => {};
  streamChat.mockImplementationOnce(
    () =>
      new Promise<string>((resolve) => {
        resolveResponse = resolve;
      }),
  );

  const threadId = startThread({
    title: "Cancelable huddle",
    starter: "you",
    participants: ["Cookie", "Kelly"],
    opening: "Research and publish a report.",
  });

  await vi.waitFor(() => expect(streamChat).toHaveBeenCalledOnce());
  const signal = streamChat.mock.calls[0]?.[0].signal;
  deleteThread(threadId);

  expect(signal?.aborted).toBe(true);
  expect(getState().threads.some((thread) => thread.id === threadId)).toBe(false);

  resolveResponse(
    '```action\n{"type":"notion_create_page","summary":"Publish report","params":{"title":"Report","body":"Finding"}}\n```\n[DONE]',
  );

  await vi.waitFor(() => {
    expect(getState().agentStatus.Cookie?.status).toBe("available");
    expect(getState().agentStatus.Kelly?.status).toBe("available");
  });
  expect(execute).not.toHaveBeenCalled();
});

test("prose assignments reach the right worker, and empty or stalled turns are retried", async () => {
  const findings =
    "Caregivers report isolation, strain and unmet needs; respite care and easier access to resources help most. Sources: https://pmc.ncbi.nlm.nih.gov/articles/PMC6794214/ and https://www.norc.org/research/library/caregivers-need-support.html";
  streamChat
    .mockResolvedValueOnce(
      "**Assigned Tasks:**\n\n* Stanley: Analyze real-world caregiving problems Porchlight can solve.\n* Keisha: Research Porchlight's target audiences and their pain points.",
    )
    .mockResolvedValueOnce(findings)
    .mockResolvedValueOnce("")
    .mockResolvedValueOnce("")
    .mockResolvedValueOnce(
      "Can I propose a handoff to Kelly or would you like to give me more direction?",
    )
    .mockResolvedValueOnce(`Audiences: adult children caring for parents. ${findings}`)
    .mockResolvedValueOnce(`Consolidated findings for review. ${findings}\n[DONE]`);

  const threadId = startThread({
    title: "Porchlight deliverables",
    starter: "you",
    participants: ["Kelly", "Stanley", "Keisha"],
    opening: "Finish planning and gather all findings and organize them for review.",
  });
  await vi.waitFor(() => {
    expect(getState().threads.find((thread) => thread.id === threadId)?.status).toBe("done");
  });

  const thread = getState().threads.find((item) => item.id === threadId)!;
  const lastUser = (call: number) =>
    streamChat.mock.calls[call]?.[0].history.at(-1).content as string;
  expect(lastUser(1)).toContain("Analyze real-world caregiving problems Porchlight can solve.");
  expect(lastUser(3)).toContain("Your reply was empty");
  expect(lastUser(4)).toContain("Research Porchlight's target audiences and their pain points.");
  expect(lastUser(5)).toContain("Do not wait or ask for direction");
  expect(thread.messages.map((m) => m.content)).not.toContain("(no comment)");
  expect(thread.messages.some((m) => m.content.startsWith("@Keisha Research Porchlight"))).toBe(
    true,
  );
  expect(thread.messages.map((m) => m.from)).toEqual([
    "you",
    "Kelly",
    "Stanley",
    "Kelly",
    "Keisha",
    "Kelly",
  ]);
});

test("work assigned in Team chat is coordinated in Staff chatter and reported back to Team chat", async () => {
  const report =
    "Consolidated findings: caregivers need respite care, mental health support and easier access to resources. Source: https://www.norc.org/research/library/caregivers-need-support.html";
  streamChat
    .mockResolvedValueOnce("* Stanley: Research caregiver pain points with sources.")
    .mockResolvedValueOnce(`Findings: ${report}`)
    .mockResolvedValueOnce(`${report}\n[DONE]`);

  const threadId = startThread({
    title: "Porchlight deliverables",
    origin: "team",
    starter: "you",
    participants: ["Kelly", "Stanley"],
    opening: "Gather all findings for Porchlight and organize them for review.",
  });
  await vi.waitFor(() => {
    expect(getState().threads.find((thread) => thread.id === threadId)?.status).toBe("done");
  });

  const update = getState().teamChat?.at(-1);
  expect(update?.from).toBe("Kelly");
  expect(update?.content).toContain('Update on "Porchlight deliverables" from Staff chatter');
  expect(update?.content).toContain("Consolidated findings");
});

test("each worker sees the team board and builds on earlier teammates' findings", async () => {
  streamChat
    .mockResolvedValueOnce(
      "Team plan:\nStanley: Identify the strongest target audiences.\nKeisha: Find partners that reach the audiences Stanley identifies.",
    )
    .mockResolvedValueOnce(
      "Strongest audience: adult children coordinating care for aging parents. Source: https://www.aarp.org/caregiving-in-the-us",
    )
    .mockResolvedValueOnce("Thanks Stanley. Keisha is next.")
    .mockResolvedValueOnce(
      "Building on Stanley's audience, Area Agencies on Aging reach adult children. Source: https://www.usaging.org",
    )
    .mockResolvedValueOnce("Consolidated plan for review.\n[DONE]");

  const threadId = startThread({
    title: "Porchlight research",
    starter: "you",
    participants: ["Kelly", "Stanley", "Keisha"],
    opening: "Divide the Porchlight market research among yourselves and consolidate it.",
  });
  await vi.waitFor(() => {
    expect(getState().threads.find((thread) => thread.id === threadId)?.status).toBe("done");
  });

  const stanleyBrief = streamChat.mock.calls[1]?.[0].history.at(-1).content as string;
  expect(stanleyBrief).toContain("Divide the Porchlight market research");
  expect(stanleyBrief).toContain(
    "- Stanley: Identify the strongest target audiences. (you, working now)",
  );
  expect(stanleyBrief).toContain(
    "- Keisha: Find partners that reach the audiences Stanley identifies. (up next)",
  );

  const keishaBrief = streamChat.mock.calls[3]?.[0].history.at(-1).content as string;
  expect(keishaBrief).toContain("- Stanley: Identify the strongest target audiences. (done)");
  expect(keishaBrief).toContain("TEAMMATES' FINDINGS SO FAR");
  expect(keishaBrief).toContain("adult children coordinating care for aging parents");
  expect(keishaBrief).toContain(
    "Your assignment: Find partners that reach the audiences Stanley identifies.",
  );
});

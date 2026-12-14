import {
  canFinish,
  coordinatorFor,
  isDone,
  isTeamStatusRequest,
  nextSpeaker,
  parseProseAssignments,
  teamConversationMode,
} from "./collab-core";
import { modelForAgent } from "./llm";
import type { Thread } from "./store";

const t = (
  from: Thread["messages"][number]["from"][],
  participants: Thread["participants"],
): Thread => ({
  id: "t",
  title: "",
  starter: "you",
  participants,
  status: "active",
  at: 0,
  messages: from.map((f, i) => ({ id: String(i), from: f, content: "", at: 0 })),
});

test("an agent asked by name speaks next", () => {
  expect(nextSpeaker(t(["Kelly"], ["Kelly", "Stanley", "Tyrone"]), "Tyrone")).toBe("Tyrone");
});
test("the first selected agent coordinates and only speaks again after a worker replies", () => {
  const thread = t(["you"], ["Kelly", "Stanley", "Tyrone"]);
  expect(coordinatorFor(thread)).toBe("Kelly");
  expect(nextSpeaker(thread)).toBe("Kelly");
  expect(nextSpeaker(t(["Kelly"], thread.participants))).toBeNull();
  expect(nextSpeaker(t(["Kelly", "Stanley"], thread.participants))).toBe("Kelly");
});
test("only the coordinator can direct the next huddle turn", () => {
  const participants = ["Kelly", "Stanley", "Tyrone"] as const;
  expect(nextSpeaker(t(["Kelly"], [...participants]), "Tyrone")).toBe("Tyrone");
  expect(nextSpeaker(t(["Stanley"], [...participants]), "Tyrone")).toBe("Kelly");
});
test("after you speak, the first agent replies", () => {
  expect(nextSpeaker(t(["you"], ["Tyrone", "Kelly"]))).toBe("Tyrone");
});
test("an agent-started handoff keeps its sender as coordinator", () => {
  const thread = { ...t(["Kelly"], ["Kelly", "Stanley"]), starter: "Kelly" as const };
  expect(coordinatorFor(thread)).toBe("Kelly");
  expect(nextSpeaker(thread, "Stanley")).toBe("Stanley");
  expect(nextSpeaker(t(["Kelly", "Stanley"], thread.participants))).toBe("Kelly");
});
test("only the coordinator can finish, and not while delegating", () => {
  const thread = t(["you"], ["Kelly", "Stanley"]);
  expect(canFinish(thread, "Stanley", "Done. [DONE]")).toBe(false);
  expect(canFinish(thread, "Kelly", "Done. [DONE]", "Stanley")).toBe(false);
  expect(canFinish(thread, "Kelly", "Done. [DONE]")).toBe(true);
});
test("conversation ends on [DONE]", () => {
  expect(isDone("Here's the plan. [DONE]")).toBe(true);
  expect(isDone("Still thinking")).toBe(false);
});

test("team prompts distinguish social conversations and activities from work", () => {
  expect(teamConversationMode("Hey team, let's just chat for fun")).toBe("social");
  expect(teamConversationMode("Let's have a team-versus-team challenge")).toBe("activity");
  expect(teamConversationMode("Can Kelly review this project?")).toBeNull();
  expect(teamConversationMode("The team has an activity dashboard for our project")).toBeNull();
});

test("team status requests are identified for coordinated, factual updates", () => {
  expect(isTeamStatusRequest("Everyone finish status updates on Porchlight")).toBe(true);
  expect(isTeamStatusRequest("Can the whole team share progress?")).toBe(true);
  expect(isTeamStatusRequest("What is my project status?")).toBe(false);
  expect(isTeamStatusRequest("Everyone chat for fun")).toBe(false);
});

test("agents use their assigned model or fall back to the default", () => {
  const settings = { model: "default-model", agentModels: { Kelly: "kelly-model" } };
  expect(modelForAgent(settings, "Kelly")).toBe("kelly-model");
  expect(modelForAgent(settings, "Stanley")).toBe("default-model");
});

import { addLessons, exportAll, getState, importAll, setState } from "./store";
describe("lessons", () => {
  it("skips duplicates and keeps 25 per agent", () => {
    let l = addLessons([], "Kelly", ["A", "a"]);
    expect(l).toHaveLength(1);
    l = addLessons(
      l,
      "Kelly",
      Array.from({ length: 30 }, (_, i) => "x" + i),
    );
    expect(l.filter((x) => x.agent === "Kelly")).toHaveLength(25);
  });
});

describe("portable backups", () => {
  it("never exports passcodes or MCP bearer tokens", () => {
    setState((state) => ({
      ...state,
      mcpServers: [{ name: "Private", url: "https://example.com/mcp", token: "secret-token" }],
      settings: {
        ...state.settings,
        passcode: "secret-passcode",
        agentModels: { Kelly: "qwen2.5-coder:7b" },
      },
    }));
    const backup = JSON.parse(exportAll());
    expect(backup.settings.passcode).toBe("");
    expect(backup.settings.autonomousResearch).toBe(true);
    expect(backup.settings.agentModels.Kelly).toBe("qwen2.5-coder:7b");
    expect(backup.mcpServers[0].token).toBeUndefined();
  });

  it("rejects malformed top-level imports and never restores secret fields", () => {
    expect(() => importAll("{")).toThrow();
    expect(() => importAll("[]")).toThrow();
    expect(() =>
      importAll(
        JSON.stringify({
          profile: "test",
          approvals: "not-an-array",
          settings: { passcode: "secret" },
          mcpServers: [{ name: "Private", url: "https://example.com/mcp", token: "secret" }],
        }),
      ),
    ).toThrow();
    expect(() =>
      importAll(
        JSON.stringify({
          chats: { Kelly: [{ id: "x", role: "assistant", content: "hello" }] },
        }),
      ),
    ).toThrow();
    expect(() =>
      importAll(
        JSON.stringify({
          metrics: [{ id: "m", kind: "chat", label: "reply", ok: "yes", ms: 10, at: 1 }],
        }),
      ),
    ).toThrow();
  });

  it("rejects unknown agents in imported model assignments", () => {
    expect(() =>
      importAll(JSON.stringify({ settings: { agentModels: { unknown: "some-model" } } })),
    ).toThrow("Invalid backup field: settings.agentModels");
  });

  it("preserves the autonomous research preference in portable backups", () => {
    importAll(JSON.stringify({ settings: { autonomousResearch: false } }));
    expect(getState().settings.autonomousResearch).toBe(false);
  });
});

test("prose assignments written without handoff blocks are recognized", () => {
  const text = `**Assigned Tasks:**

* Stanley: Conduct in-depth analysis of real-world caregiving problems.
* Keisha: Research the target audiences for Porchlight.
- **Tyrone** - Create a market trends report for Porchlight.
Cookie is great.`;
  const found = parseProseAssignments(text, [
    { id: "Stanley", name: "Stanley" },
    { id: "Keisha", name: "Keisha" },
    { id: "Tyrone", name: "Tyrone" },
    { id: "Cookie", name: "Cookie" },
  ]);
  expect(Object.fromEntries(found)).toEqual({
    Stanley: "Conduct in-depth analysis of real-world caregiving problems.",
    Keisha: "Research the target audiences for Porchlight.",
    Tyrone: "Create a market trends report for Porchlight.",
  });
});

test("inline section assignments are recognized and a teammate can get more than one", () => {
  const text = `1. **Target Audience & Market Demand**: Stanley (learning) will lead this effort.
2. **Competitor & Alternative Solutions**: Cookie (open-ended web/tools) will identify 10-15 competitors.
3. **Paid Advertising**: Stanley (learning) will investigate affordable ways to reach customers.`;
  const found = parseProseAssignments(text, [
    { id: "Stanley", name: "Stanley" },
    { id: "Cookie", name: "Cookie" },
  ]);
  expect(found.get("Cookie")).toBe(
    "Competitor & Alternative Solutions: identify 10-15 competitors.",
  );
  expect(found.get("Stanley")).toBe(
    "Target Audience & Market Demand: lead this effort.; Paid Advertising: investigate affordable ways to reach customers.",
  );
});

import { describe, it, expect } from "vitest";
import { parseBlocks } from "./parse";

describe("parseBlocks", () => {
  it("routes action blocks out of the visible text so they need approval", () => {
    const p = parseBlocks(
      'Sure.\n```action\n{"type":"send_email","summary":"Email Dr. Lee","params":{"to":"a@b.c"}}\n```',
    );
    expect(p.actions).toHaveLength(1);
    expect(p.actions[0]?.type).toBe("send_email");
    expect(p.text).toBe("Sure.");
  });
  it("parses handoffs between agents", () => {
    const p = parseBlocks('```handoff\n{"to":"Stanley","message":"quiz her"}\n```');
    expect(p.handoffs[0]).toEqual({ to: "Stanley", message: "quiz her" });
  });
  it("hides malformed control syntax without executing it", () => {
    const p = parseBlocks("I can help.\n```action\nnot json\n```\nPlease try again.");
    expect(p.actions).toHaveLength(0);
    expect(p.invalidBlocks).toBe(1);
    expect(p.text).not.toContain("not json");
    expect(p.text).toContain("I can help.");
    expect(p.text).toContain("Please try again.");
  });
});

import { mergeProject } from "./store";
describe("projects", () => {
  it("parses a project block and merges by name", () => {
    const p = parseBlocks(
      'ok\n```project\n{"name":"Agentic OS","status":"active","next":["ship"]}\n```',
    );
    expect(p.projects[0]?.name).toBe("Agentic OS");
    let list = mergeProject([], p.projects[0]!, "a");
    list = mergeProject(
      list,
      { name: "agentic os", status: "shipped", summary: "", stack: "", next: [] },
      "b",
    );
    expect(list).toHaveLength(1);
    expect(list[0]?.status).toBe("shipped");
    expect(list[0]?.next).toEqual(["ship"]);
  });
});

describe("plans and lessons", () => {
  it("parses a plan into steps and a lesson", () => {
    const p = parseBlocks(
      'ok\n```plan\n{"goal":"RAG","steps":["pick embedder","build index"],"acceptanceCriteria":["A local index is built"],"deliverable":"Working index"}\n```\n```lesson\n{"lesson":"Ask before booking"}\n```',
    );
    expect(p.plans[0]?.steps).toEqual(["pick embedder", "build index"]);
    expect(p.plans[0]?.acceptanceCriteria).toEqual(["A local index is built"]);
    expect(p.plans[0]?.deliverable).toBe("Working index");
    expect(p.lessons).toEqual(["Ask before booking"]);
    expect(p.text).toBe("ok");
  });
});

describe("blocks fenced as json", () => {
  it("recovers an action, handoff, or plan fenced as json but leaves ordinary JSON visible", () => {
    const p = parseBlocks(
      'Publishing now.\n```json\n{"type":"notion_create_page","summary":"Report","params":{"title":"Apps"}}\n```\n```\n{"to":"Stanley","message":"Research pain points"}\n```\n```json\n{"goal":"Compare","steps":["search","write"]}\n```\nExample config:\n```json\n{"type":"module","name":"app"}\n```',
    );
    expect(p.actions.map((a) => a.type)).toEqual(["notion_create_page"]);
    expect(p.handoffs).toEqual([{ to: "Stanley", message: "Research pain points" }]);
    expect(p.plans[0]?.steps).toEqual(["search", "write"]);
    expect(p.text).toContain('{"type":"module","name":"app"}');
    expect(p.text).not.toContain("notion_create_page");
  });
});

test("an action fenced with an arbitrary label such as fenced is recovered", () => {
  const parsed = parseBlocks(
    'Here it is.\n```fenced\n{"type":"notion_create_page","summary":"Publish","params":{"title":"Report","body":"Findings"}}\n```',
  );
  expect(parsed.actions.map((a) => a.type)).toEqual(["notion_create_page"]);
});

test("an action whose JSON has raw line breaks and a trailing comma is still recovered", () => {
  const parsed = parseBlocks(
    '```action\n{"type":"notion_create_page","summary":"Publish","params":{"title":"Report","body":"Line one\nLine two",},}\n```',
  );
  expect(parsed.invalidBlocks).toBe(0);
  expect(parsed.actions[0]?.params).toEqual({ title: "Report", body: "Line one\nLine two" });
});

test("a fence labelled with an action type is recovered as that action", () => {
  const parsed = parseBlocks(
    'Searching.\n```web_search\n{"query": "CareZone features and pricing"}\n```',
  );
  expect(parsed.actions).toEqual([
    {
      type: "web_search",
      summary: "web_search",
      params: { query: "CareZone features and pricing" },
    },
  ]);
});

test("an action fence with one JSON object per line runs every action", () => {
  const parsed = parseBlocks(
    '```action\n{"type":"read_url","summary":"A","params":{"url":"https://a.example"}}\n{"type":"read_url","summary":"B","params":{"url":"https://b.example"}}\n```',
  );
  expect(parsed.invalidBlocks).toBe(0);
  expect(parsed.actions.map((a) => a.params["url"])).toEqual([
    "https://a.example",
    "https://b.example",
  ]);
});

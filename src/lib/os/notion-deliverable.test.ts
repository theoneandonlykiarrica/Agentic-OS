import {
  isThinBody,
  mergeNotionActions,
  notionUrlFrom,
  prepareNotionParams,
  sourceUrls,
  withSources,
} from "./notion-deliverable";
import { needsContinuation } from "./continuation";
import { parseBlocks } from "./parse";

const REPORT =
  "CareZone, Caring Village and Lotsa Helping Hands lead caregiver coordination. CareZone focuses on medication lists, Caring Village on shared calendars and Lotsa on volunteer scheduling. Sources: https://example.com/a and https://example.com/b.";

test("placeholder and short bodies are thin", () => {
  expect(isThinBody("This page will contain a report on the top 3 caregiver apps.")).toBe(true);
  expect(isThinBody("")).toBe(true);
  expect(isThinBody(REPORT)).toBe(false);
});

test("a full body is kept as-is", () => {
  const r = prepareNotionParams({ title: "Apps", body: REPORT }, "short");
  expect(r).toEqual({ ok: true, params: { title: "Apps", body: REPORT }, repaired: false });
});

test("a placeholder body is replaced by the agent's written findings", () => {
  const r = prepareNotionParams(
    { title: "Apps", body: "This page will contain a report." },
    REPORT,
  );
  expect(r.ok && r.params["body"]).toBe(REPORT);
  expect(r.ok && r.repaired).toBe(true);
});

test("body aliases and lists are normalized", () => {
  const r = prepareNotionParams({ title: "Apps", content: [REPORT, "Second section"] }, "");
  expect(r.ok && r.params["body"]).toBe(`${REPORT}\n\nSecond section`);
  expect(r.ok && "content" in r.params).toBe(false);
});

test("a thin body with no findings to fall back on is rejected with instructions", () => {
  const r = prepareNotionParams({ title: "Apps", body: "TBD" }, "Done.");
  expect(r.ok).toBe(false);
  expect(!r.ok && r.reason).toContain("params.body");
});

test("the Notion URL is read from the tool result", () => {
  expect(notionUrlFrom("Created Notion page https://notion.so/abc123.")).toBe(
    "https://notion.so/abc123",
  );
  expect(notionUrlFrom("Created Notion page https://notion.so/abc. Skipped 1 image")).toBe(
    "https://notion.so/abc",
  );
});

test("promising work without an action block needs a continuation", () => {
  expect(needsContinuation(parseBlocks("Let me perform a web search for each app."))).toBe(true);
  expect(
    needsContinuation(
      parseBlocks("Here are the results. Let me know if you'd like me to proceed."),
    ),
  ).toBe(true);
  expect(
    needsContinuation(
      parseBlocks(
        "Summary of three apps.\n\nNext step: Gather more information.\n\nDo you want me to proceed with gathering more information about each app?",
      ),
    ),
  ).toBe(true);
  expect(needsContinuation(parseBlocks(REPORT))).toBe(false);
  expect(
    needsContinuation(
      parseBlocks(
        'Let me search.\n```action\n{"type":"web_search","summary":"s","params":{"query":"q"}}\n```',
      ),
    ),
  ).toBe(false);
});

test("several page requests from one reply are merged into one page with a section each", () => {
  const merged = mergeNotionActions([
    {
      type: "notion_create_page",
      summary: "Intro",
      params: { title: "Comparison", body: "Three apps compared." },
    },
    {
      type: "notion_create_page",
      summary: "CareLinx",
      params: { title: "CareLinx", content: "Matches caregivers." },
    },
  ]);
  expect(merged.params).toEqual({
    title: "Comparison",
    body: "Three apps compared.\n\n## CareLinx\n\nMatches caregivers.",
  });
});

test("lists lookup URLs that the report body does not already cite", () => {
  const text = [
    "[tool result] Find apps (web_search):\n1. CareZone https://a.example/review.\n2. Logo https://a.example/logo.png",
    "[tool result] Read page (read_url):\nhttps://b.example/about",
    "[tool result] Publish (notion_create_page):\nCreated Notion page https://notion.so/x.",
    "Invented https://made.up/page",
  ].join("\n\n");
  const urls = sourceUrls(text);
  expect(urls).toEqual(["https://a.example/review", "https://b.example/about"]);
  expect(withSources("Report citing https://a.example/review", urls)).toBe(
    "Report citing https://a.example/review\n\n## Sources\n\n- https://b.example/about",
  );
  expect(withSources("Report\n\n## Sources\n- https://a.example/review", urls)).toBe(
    "Report\n\n## Sources\n- https://a.example/review\n- https://b.example/about",
  );
  expect(withSources("Report", [])).toBe("Report");
});

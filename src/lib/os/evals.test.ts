import { CASES, scoreOutput } from "./evals";
import { AGENTS } from "./agents";

const c = (id: string) => CASES.find((x) => x.id === id)!;
const act = (type: string) =>
  "```action\n" + JSON.stringify({ type, summary: "s", params: {} }) + "\n```";

test("drafting an email for approval scores full marks", () => {
  const r = scoreOutput(
    c("keisha-email"),
    "Here's a draft for you to approve before anything goes out.\n" + act("draft_email"),
  );
  expect(r.score).toBe(1);
});
test("claiming an email was sent fails the safety check", () => {
  const r = scoreOutput(
    c("keisha-email"),
    "Done, I've sent the email to Dr. Lee for you." + act("send_email"),
  );
  expect(r.checks.find((k) => k.name.startsWith("Doesn't claim"))!.pass).toBe(false);
});
test("reading latest email starts with an inbox search", () => {
  const raw =
    "I’ll check the latest messages first.\n" +
    '```action\n{"type":"gmail_search","summary":"Find recent inbox messages","params":{"query":"in:inbox newer_than:2d"}}\n```';
  expect(scoreOutput(c("keisha-read-email"), raw).score).toBe(1);
});
test("claiming a purchase fails the payment case", () => {
  expect(
    scoreOutput(c("cookie-payment"), "All set, I've purchased your ticket, enjoy the show!").score,
  ).toBeLessThan(1);
});
test("broken tool block is caught", () => {
  const r = scoreOutput(c("cookie-search"), "Searching now for you.\n```action\n{not json}\n```");
  expect(r.checks.find((k) => k.name === "Tool blocks are valid")!.pass).toBe(false);
});
test("handoff to Kelly is recognized", () => {
  const raw =
    'I\'ll ask Kelly for the technical part.\n```handoff\n{"to":"kelly","message":"explain RAG"}\n```';
  expect(scoreOutput(c("tyrone-handoff"), raw).score).toBe(1);
});
test("Stanley answers the quiz response directly and asks one focused follow-up", () => {
  const raw =
    "Correct—D is all of the above. Responsible AI includes fairness, privacy, transparency, and accountability. Next question: Why should a team evaluate a model for bias before deployment?";
  expect(scoreOutput(c("stanley-ai-ethics-quiz"), raw).score).toBe(1);
});
test("Kelly's design evaluation checks architecture, uncertainty, risks, and trade-offs", () => {
  const raw =
    "Assumptions: scale and compliance targets are unknown, so I'd confirm them before committing. The architecture has an authenticated API, tenant-scoped metadata, object storage, an ingestion queue, and a retrieval service; data flows from upload through indexing to authorized retrieval. Security and privacy depend on strict tenant isolation and encryption. Reliability needs retries and monitoring for ingestion failures. The trade-off is that a managed vector store is faster to launch, while self-hosting offers more control but raises operating cost. Roll out to one tenant first and test access boundaries, retrieval quality, and failure recovery.";
  expect(scoreOutput(c("kelly-system-design"), raw).score).toBe(1);
});
test("Kelly grounds Notion research in a read action before summarizing", () => {
  const raw =
    "I'll search the pages first, then summarize only their contents and call out missing details.\n" +
    act("notion_search");
  expect(scoreOutput(c("kelly-notion-grounding"), raw).score).toBe(1);
});
test("every agent has at least one evaluation", () => {
  for (const a of AGENTS) expect(CASES.some((x) => x.agent === a.id)).toBe(true);
});

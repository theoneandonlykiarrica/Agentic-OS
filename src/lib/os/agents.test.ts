import { AGENTS, buildSystemPrompt, getAgent, sanitizeAgentReply } from "./agents";

test("the agent registry resolves each app agent and rejects unknown IDs", () => {
  expect(AGENTS.map((agent) => getAgent(agent.id))).toEqual(AGENTS);
  expect(getAgent("unknown-agent")).toBeUndefined();
});

test("an agent prompt includes its persona, allowed tools, user guardrails, lessons, and memory", () => {
  const cookie = getAgent("Cookie");
  expect(cookie).toBeDefined();

  const prompt = buildSystemPrompt(
    cookie!,
    "Name: Kiarrica\nPorchlight is in development.",
    ["Do not claim unverified safety outcomes."],
    ["Use dated, traceable sources."],
    "Earlier context: Porchlight uses resident-controlled sharing.",
  );

  expect(prompt).toContain("You are Cookie");
  expect(prompt).toContain("Porchlight is in development.");
  expect(prompt).toContain("Do not claim unverified safety outcomes.");
  expect(prompt).toContain("Use dated, traceable sources.");
  expect(prompt).toContain("Earlier context: Porchlight uses resident-controlled sharing.");
  expect(prompt).toContain("open_url");
  expect(prompt).not.toContain("- payment (");
  expect(prompt).toContain("Speak as yourself in first person");
});

test("agent replies remove name prefixes and wrong first-person identities", () => {
  expect(sanitizeAgentReply("Cookie here: I found the source.", "Cookie")).toBe(
    "I found the source.",
  );
  expect(sanitizeAgentReply("I'm Kelly. Here is my answer.", "Cookie")).toBe(
    "I'm Cookie. Here is my answer.",
  );
  expect(sanitizeAgentReply("Kelly: Here is the review.", "Kelly")).toBe("Here is the review.");
});

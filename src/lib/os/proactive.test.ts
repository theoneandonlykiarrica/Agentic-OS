import { claimProactiveSlot, nextTeamProactiveAgent } from "./proactive";

test("proactive attempts are throttled independently by channel", () => {
  localStorage.clear();
  expect(claimProactiveSlot("team", 1_000)).toBe(true);
  expect(claimProactiveSlot("team", 1_001)).toBe(false);
  expect(claimProactiveSlot("agent:Cookie", 1_001)).toBe(true);
});

test("team proactive speakers rotate and skip busy agents", () => {
  expect(nextTeamProactiveAgent("Kelly", ["Stanley"])).toBe("Keisha");
  expect(nextTeamProactiveAgent(undefined, ["Kelly", "Stanley", "Keisha", "Cookie"])).toBe("Tyrone");
  expect(nextTeamProactiveAgent("Tyrone", ["Kelly", "Stanley", "Keisha", "Cookie", "Tyrone"])).toBeNull();
});

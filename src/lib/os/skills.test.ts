import { describe, expect, it } from "vitest";
import { buildSkillContext, matchingSkills } from "./skills";
import type { Skill } from "./store";

const skill: Skill = {
  id: "polisher",
  name: "Substack Polisher",
  description: "Polish articles",
  triggers: ["substack", "essay"],
  instructions: "Preserve the author's voice.",
  checklist: ["Check hook", "Remove repetition"],
  constraints: ["Do not invent experiences"],
  agents: ["Tyrone"],
  enabled: true,
  at: 1,
};

describe("skills", () => {
  it("matches only enabled skills assigned to the agent", () => {
    expect(matchingSkills([skill], "Tyrone", "Help with my Substack essay")).toEqual([skill]);
    expect(matchingSkills([skill], "Kelly", "Help with my Substack essay")).toEqual([]);
    expect(matchingSkills([{ ...skill, enabled: false }], "Tyrone", "Substack")).toEqual([]);
  });

  it("builds instructions, checklist and constraints for the model", () => {
    const context = buildSkillContext([skill], "Tyrone", "Polish this essay");
    expect(context).toContain("ACTIVE SKILLS");
    expect(context).toContain("Preserve the author's voice");
    expect(context).toContain("Check hook");
    expect(context).toContain("Do not invent experiences");
  });

  it("returns no context when no skill triggers match", () => {
    expect(buildSkillContext([skill], "Tyrone", "Review this pull request")).toBe("");
  });
});

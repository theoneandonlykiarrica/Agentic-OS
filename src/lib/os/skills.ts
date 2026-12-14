import type { AgentId } from "./agents";
import type { Skill } from "./store";

export function matchingSkills(skills: Skill[], agentId: AgentId, task: string) {
  const haystack = task.toLowerCase();
  return skills.filter((skill) => {
    if (!skill.enabled || !skill.agents.includes(agentId)) return false;
    const triggers = skill.triggers.map((trigger) => trigger.trim().toLowerCase()).filter(Boolean);
    if (!triggers.length) return false;
    return triggers.some((trigger) => haystack.includes(trigger));
  });
}

export function buildSkillContext(skills: Skill[], agentId: AgentId, task: string) {
  const matched = matchingSkills(skills, agentId, task);
  if (!matched.length) return "";
  return `\n\nACTIVE SKILLS:\n${matched
    .map((skill) => {
      const checklist = skill.checklist.length
        ? `\nChecklist:\n${skill.checklist.map((step) => `- ${step}`).join("\n")}`
        : "";
      const constraints = skill.constraints.length
        ? `\nConstraints:\n${skill.constraints.map((rule) => `- ${rule}`).join("\n")}`
        : "";
      return `## ${skill.name}\n${skill.instructions}${checklist}${constraints}`;
    })
    .join("\n\n")}`;
}

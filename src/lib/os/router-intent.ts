// Cheap keyword router for the home composer (runs offline, no model call).
import type { AgentId } from "./agents";
const RULES: [AgentId, RegExp][] = [
  [
    "Kelly",
    /\b(code|bug|repo|api|architect|deploy|typescript|python|react|review my|vs ?code|function|database)\b/i,
  ],
  ["Stanley", /\b(study|quiz|learn|teach|exam|class|homework|trivia|school|explain)\b/i],
  ["Keisha", /\b(email|call|appointment|doctor|schedule|cancel|book|remind|phone|inbox)\b/i],
  ["Tyrone", /\b(write|essay|substack|draft a post|article|story|blog|outline)\b/i],
];
export function routeIntent(t: string): AgentId {
  return RULES.find(([, r]) => r.test(t))?.[0] ?? "Cookie";
}

export function routeIntents(t: string): AgentId[] {
  if (/(\bhey\b|\bhi\b)\s+(team|everyone)|\beveryone\b|\ball agents\b|\bteam\b/i.test(t))
    return ["Kelly", "Stanley", "Keisha", "Cookie", "Tyrone"];

  const matches = RULES.filter(([, rule]) => rule.test(t)).map(([id]) => id);
  if (/who can help|project|help me figure|open-ended|best person/i.test(t)) {
    for (const id of ["Kelly", "Cookie"] as AgentId[]) if (!matches.includes(id)) matches.unshift(id);
  }
  if (!matches.length) matches.push("Cookie");
  return [...new Set(matches)].slice(0, 4);
}

import { ACTIONS } from "./actions";
// Extracts structured blocks (action / handoff / note) from model output.
export interface Parsed {
  text: string;
  actions: { type: string; summary: string; params: Record<string, unknown> }[];
  handoffs: { to: string; message: string }[];
  notes: { title: string; body: string }[];
  plans: {
    goal: string;
    steps: string[];
    acceptanceCriteria: string[];
    constraints: string[];
    deliverable: string;
  }[];
  lessons: string[];
  projects: { name: string; status: string; summary: string; stack: string; next: string[] }[];
  invalidBlocks: number;
}
// Small models put raw line breaks inside JSON strings or leave trailing commas; repair those before giving up.
export function parseLooseJson(body: string): unknown {
  const text = body.trim();
  try {
    return JSON.parse(text);
  } catch {
    let out = "";
    let inString = false;
    let escaped = false;
    for (const ch of text) {
      if (inString && !escaped && (ch === "\n" || ch === "\r" || ch === "\t")) {
        out += ch === "\n" ? "\\n" : ch === "\t" ? "\\t" : "";
        continue;
      }
      if (ch === '"' && !escaped) inString = !inString;
      escaped = inString && ch === "\\" && !escaped;
      out += ch;
    }
    return JSON.parse(out.replace(/,\s*([}\]])/g, "$1"));
  }
}

// One action fence may hold an array or one JSON object per line.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parseActionValues(body: string): any[] {
  try {
    const j = parseLooseJson(body);
    return Array.isArray(j) ? j : [j];
  } catch (error) {
    const lines = body.split("\n").filter((l) => l.trim());
    if (lines.length < 2 || !lines.every((l) => l.trim().startsWith("{"))) throw error;
    return lines.map((l) => JSON.parse(l));
  }
}

export function parseBlocks(raw: string): Parsed {
  const out: Parsed = {
    text: raw,
    actions: [],
    handoffs: [],
    notes: [],
    projects: [],
    plans: [],
    lessons: [],
    invalidBlocks: 0,
  };
  // Small models often fence a block as ```json (or bare ```); recover the ones whose shape is unambiguous.
  const inferred = raw.replace(
    /```((?:(?!(?:action|handoff|plan|note|lesson|project)\b)[A-Za-z_]+)?)[ \t]*\n(\{[\s\S]*?\})\s*```/g,
    (m, label: string, body: string) => {
      try {
        const j = parseLooseJson(body) as {
          type?: unknown;
          params?: unknown;
          to?: unknown;
          message?: unknown;
          goal?: unknown;
          steps?: unknown;
        };
        const kind =
          typeof j.type === "string" &&
          /^[a-z]+(?:_[a-z]+)+$/.test(j.type) &&
          j.params &&
          typeof j.params === "object"
            ? "action"
            : typeof j.to === "string" &&
                typeof j.message === "string" &&
                Object.keys(j).length === 2
              ? "handoff"
              : typeof j.goal === "string" && Array.isArray(j.steps)
                ? "plan"
                : null;
        if (kind) return "```" + kind + "\n" + body + "\n```";
        // ```web_search {"query":"..."}: the fence label is the action type and the JSON is its params.
        if (label && label in ACTIONS && typeof j.type !== "string")
          return (
            "```action\n" + JSON.stringify({ type: label, summary: label, params: j }) + "\n```"
          );
        return m;
      } catch {
        return m;
      }
    },
  );
  const re = /```(action|handoff|note|project|plan|lesson)\s*\n([\s\S]*?)```/g;
  out.text = inferred
    .replace(re, (_m, kind: string, body: string) => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const j = kind === "action" ? parseActionValues(body) : (parseLooseJson(body) as any);
        if (kind === "action")
          for (const a of j)
            if (a && typeof a.type === "string")
              out.actions.push({
                type: a.type,
                summary: String(a.summary ?? a.type),
                params: a.params ?? {},
              });
        if (kind === "handoff" && typeof j.to === "string")
          out.handoffs.push({ to: j.to, message: String(j.message ?? "") });
        if (kind === "note" && typeof j.title === "string")
          out.notes.push({ title: j.title, body: String(j.body ?? "") });
        if (kind === "plan" && Array.isArray(j.steps))
          out.plans.push({
            goal: String(j.goal ?? ""),
            steps: j.steps.map(String).filter(Boolean),
            acceptanceCriteria: Array.isArray(j.acceptanceCriteria)
              ? j.acceptanceCriteria.map(String).filter(Boolean)
              : [],
            constraints: Array.isArray(j.constraints)
              ? j.constraints.map(String).filter(Boolean)
              : [],
            deliverable: String(j.deliverable ?? ""),
          });
        if (kind === "lesson" && typeof j.lesson === "string" && j.lesson.trim())
          out.lessons.push(j.lesson.trim());
        if (kind === "project" && typeof j.name === "string")
          out.projects.push({
            name: j.name,
            status: String(j.status ?? "active"),
            summary: String(j.summary ?? ""),
            stack: String(j.stack ?? ""),
            next: Array.isArray(j.next) ? j.next.map(String) : [],
          });
      } catch {
        out.invalidBlocks += 1;
        return "";
      }
      return "";
    })
    .trim();
  return out;
}

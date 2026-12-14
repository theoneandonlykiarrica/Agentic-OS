// Detects replies that promise more work but emit no action block, so the runtime can
// nudge the agent once instead of stalling (common with small local models).
import type { parseBlocks } from "./parse";

const PROMISE =
  /\b(?:let me|i(?:'| a)?ll|i will|i'm going to|i am going to|next,? i|now i)\b[^.\n]{0,80}\b(?:search|look|research|read|gather|check|find|fetch|create|publish|draft|write|compile|run|perform|prepare|summari[sz]e)/i;
const PERMISSION =
  /\b(?:let me know if you(?:'d| would) like me to|(?:do|would) you (?:want|like) me to|shall i|should i)\s+(?:proceed|continue|go ahead|start|move on|gather|research|search|look|dig|compile|publish|create)\b|^\s*next step:/im;

export const CONTINUE_NUDGE =
  "You described work you would do but did not emit an action block, so nothing ran. If you need a tool, emit it now in a fence labelled exactly action (```action then the JSON on the next line). Otherwise, give your complete final answer with the findings. Do not ask for permission to proceed.";

export const INVALID_BLOCK_NUDGE =
  "Your action block was not valid JSON, so nothing ran. Send it again as one fenced action block with valid JSON: put the whole value of each field on one line and write line breaks inside strings as \\n.";

export function needsContinuation(parsed: ReturnType<typeof parseBlocks>) {
  if (parsed.actions.length || parsed.handoffs.length || parsed.plans.length) return false;
  return PROMISE.test(parsed.text) || PERMISSION.test(parsed.text);
}

/** A worker that asks for direction or waits instead of doing its assigned work. */
export function asksForDirection(text: string) {
  return (
    text.length < 800 &&
    /\b(?:would you like me to|should i|can i|shall i|let me know|waiting for|give me more direction|how (?:would you like|should) (?:me|i) (?:to )?proceed)\b/i.test(
      text,
    )
  );
}

export const NOTION_REPORT_NUDGE =
  "Your notion_create_page block was cut off, so nothing ran. Do not send a page action. Write the complete report as plain text in your reply (every finding, detail and source link); once it is verified it is published to Notion for you.";

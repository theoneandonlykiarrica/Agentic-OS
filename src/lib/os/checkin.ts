// Hands-free "All right, y'all, what's going on?" check-in.
// Each agent is asked for a briefing; agents with nothing to report stay silent.
import { AGENTS } from "./agents";
import { ask } from "./runtime";
import { speak } from "./voice";

const WAKE = [
  /\b(?:all\s+right|alright|okay|ok)[,;:]?\s+(?:y['’]?all|team)\b/i,
  /\b(?:hey|yo)\s+(?:y['’]?all|team)\b/i,
  /\b(?:okay|ok)[,;:]?\s+i\s+need\s+help\b/i,
  /\bwhat\s+(?:are\s+)?y['’]?all\s+(?:doing|up(?:\s+to)?|need|think)\b/i,
  /what'?s going on/i,
  /what'?s (up|new|happening)/i,
  /\by'?all\b.*\b(update|status|report)/i,
  /\b(check[- ]?in|status report|brief me|catch me up)\b/i,
];
export const isCheckInPhrase = (t: string) => WAKE.some((r) => r.test(t));

const ACTIVATION =
  /\b(?:all\s+right|alright|okay|ok)[,;:]?\s+(?:y['’]?all|team)\b|\b(?:hey|yo)\s+(?:y['’]?all|team)\b|\b(?:okay|ok)(?=[,;:]?\s+i\s+need\s+help\b)/i;
const END_SESSION = /\b(?:that[’']?s|that\s+is)\s+it\b/i;

export function wakePrompt(previous: string, current: string) {
  const transcript = `${previous} ${current}`.trim();
  const activation = ACTIVATION.exec(transcript);
  if (activation?.index !== undefined)
    return transcript
      .slice(activation.index + activation[0].length)
      .trim()
      .replace(/^[,.:;!?-]+\s*/, "");

  const wake = WAKE.map((pattern) => pattern.exec(transcript))
    .filter((match): match is RegExpExecArray => !!match)
    .sort((a, b) => a.index - b.index)[0];
  return wake ? transcript.slice(wake.index).trim() : null;
}

export function beforeEndPhrase(transcript: string) {
  const end = END_SESSION.exec(transcript);
  return {
    ended: !!end,
    text: (end ? transcript.slice(0, end.index) : transcript).trim(),
  };
}

export const SILENT = "NOTHING";
export const isSilentReply = (t: string) =>
  !t.trim() || /^\W*nothing\W*$/i.test(t.trim()) || /^\W*nothing to report\W*$/i.test(t.trim());

const PROMPT = `The user just called a team check-in ("what's going on?"). In 1-3 spoken sentences, tell them only what matters from YOUR area: due or overdue tasks, pending approvals, reminders, questions you need answered, or a nudge to keep them accountable. Speak naturally, no markdown, no action blocks. If you genuinely have nothing worth saying, reply with exactly: ${SILENT}`;

let running = false;
export async function runCheckIn(onUpdate?: (agent: string, text: string | null) => void) {
  if (running) return;
  running = true;
  try {
    // Ask everyone in parallel, then speak one at a time in roster order.
    const replies = AGENTS.map((a) =>
      ask(a.id, PROMPT, { from: "Check-in", hop: 99 }).then((r) => r.content),
    );
    let anyone = false;
    for (let i = 0; i < AGENTS.length; i++) {
      const a = AGENTS[i]!;
      const text = await replies[i]!;
      if (isSilentReply(text)) {
        onUpdate?.(a.name, null);
        continue;
      }
      anyone = true;
      onUpdate?.(a.name, text);
      await speak(`${a.name} here. ${text}`, a.voice, a.id);
    }
    if (!anyone) onUpdate?.("Team", null);
  } finally {
    running = false;
  }
}

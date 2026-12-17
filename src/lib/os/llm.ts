// Local model client. Talks to Ollama (or any OpenAI-compatible local server on the same API)
// directly from the browser. Nothing leaves the machine.
import type { Metric, Msg, Settings } from "./store";
import type { AgentId } from "./agents";
import { record } from "./metrics";

export function modelForAgent(settings: Pick<Settings, "model" | "agentModels">, agent: AgentId) {
  return settings.agentModels[agent] || settings.model;
}

export function modelForChecker(
  settings: Pick<Settings, "model" | "agentModels" | "checkerModel">,
  agent: AgentId,
) {
  return settings.checkerModel || modelForAgent(settings, agent);
}

export async function checkOllama(url: string): Promise<string[] | null> {
  try {
    const r = await fetch(`${url}/api/tags`);
    if (!r.ok) return null;
    const j = (await r.json()) as { models?: { name: string }[] };
    return (j.models ?? []).map((m) => m.name);
  } catch {
    return null;
  }
}

export async function streamChat(opts: {
  url: string;
  model: string;
  system: string;
  history: Pick<Msg, "role" | "content">[];
  onToken: (t: string) => void;
  signal?: AbortSignal;
  /** What to record this call as in Performance (omit to skip tracking). */
  track?: { kind: Metric["kind"]; agent?: string; label: string };
}): Promise<string> {
  const t0 = performance.now();
  let first: number | undefined;
  let stats: { eval_count?: number; eval_duration?: number } = {};
  const done = (ok: boolean) =>
    opts.track &&
    record({
      ...opts.track,
      ok,
      ms: Math.round(performance.now() - t0),
      model: opts.model,
      ...(first != null ? { firstTokenMs: Math.round(first - t0) } : {}),
      ...(stats.eval_count ? { tokens: stats.eval_count } : {}),
      ...(stats.eval_count && stats.eval_duration
        ? { tokPerSec: Math.round((stats.eval_count / (stats.eval_duration / 1e9)) * 10) / 10 }
        : {}),
    });
  try {
    const out = await streamInner(
      opts,
      () => (first ??= performance.now()),
      (st) => (stats = st),
    );
    done(true);
    return out;
  } catch (e) {
    done(false);
    throw e;
  }
}

/** Ollama defaults to a 4k context and silently drops the start of longer prompts (the instructions). */
export function contextSizeFor(system: string, history: { content: string }[]) {
  const chars = system.length + history.reduce((n, m) => n + m.content.length, 0);
  const needed = Math.ceil(chars / 3.5) + 1500;
  return Math.min(32768, Math.max(4096, Math.ceil(needed / 2048) * 2048));
}

async function streamInner(
  opts: Parameters<typeof streamChat>[0],
  onFirst: () => void,
  onStats: (s: { eval_count?: number; eval_duration?: number }) => void,
): Promise<string> {
  const res = await fetch(`${opts.url}/api/chat`, {
    method: "POST",
    signal: opts.signal ?? null,
    body: JSON.stringify({
      model: opts.model,
      stream: true,
      messages: [{ role: "system", content: opts.system }, ...opts.history],
      options: { num_ctx: contextSizeFor(opts.system, opts.history) },
    }),
  });
  if (!res.ok || !res.body)
    throw new Error(`Local model error ${res.status}. Is Ollama running and the model pulled?`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "",
    full = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const j = JSON.parse(line) as {
        message?: { content?: string };
        done?: boolean;
        eval_count?: number;
        eval_duration?: number;
      };
      if (j.done) onStats(j);
      const t = j.message?.content ?? "";
      if (t) onFirst();
      full += t;
      opts.onToken(t);
    }
  }
  return full;
}

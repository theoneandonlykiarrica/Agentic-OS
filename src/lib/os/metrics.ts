// Local performance tracking. Every model reply, tool run, staff turn and approval decision
// records one Metric (kept in this browser, last 2000). Summaries are pure so they're testable.
import { getState, setState, uid, type Metric } from "./store";

const MAX = 2000;
export function record(m: Omit<Metric, "id" | "at"> & { at?: number }) {
  if (typeof window === "undefined") return;
  const full: Metric = { id: uid(), at: Date.now(), ...m };
  setState((s) => ({ ...s, metrics: [full, ...s.metrics].slice(0, MAX) }));
}

/** Times an async step and records it. Errors are recorded as failures and re-thrown. */
export async function timed<T>(
  base: Omit<Metric, "id" | "at" | "ms" | "ok">,
  fn: () => Promise<T>,
  okOf: (r: T) => boolean = () => true,
): Promise<T> {
  const t0 = performance.now();
  try {
    const r = await fn();
    record({ ...base, ok: okOf(r), ms: Math.round(performance.now() - t0) });
    return r;
  } catch (e) {
    record({ ...base, ok: false, ms: Math.round(performance.now() - t0) });
    throw e;
  }
}

export function percentile(xs: number[], p: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
}

export interface Summary {
  key: string;
  count: number;
  successRate: number; // 0..1
  avgMs: number;
  p95Ms: number;
  avgFirstTokenMs: number | null;
  avgTokPerSec: number | null;
}
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function summarize(ms: Metric[], keyOf: (m: Metric) => string): Summary[] {
  const groups = new Map<string, Metric[]>();
  for (const m of ms) groups.set(keyOf(m), [...(groups.get(keyOf(m)) ?? []), m]);
  return [...groups.entries()]
    .map(([key, g]) => {
      const ft = g.flatMap((m) => (m.firstTokenMs != null ? [m.firstTokenMs] : []));
      const tps = g.flatMap((m) => (m.tokPerSec != null ? [m.tokPerSec] : []));
      return {
        key,
        count: g.length,
        successRate: g.filter((m) => m.ok).length / g.length,
        avgMs: Math.round(avg(g.map((m) => m.ms))),
        p95Ms: percentile(
          g.map((m) => m.ms),
          95,
        ),
        avgFirstTokenMs: ft.length ? Math.round(avg(ft)) : null,
        avgTokPerSec: tps.length ? Math.round(avg(tps) * 10) / 10 : null,
      };
    })
    .sort((a, b) => b.count - a.count);
}

/** Share of proposed actions you approved (low = agents propose things you don't want). */
export function approvalRate(ms: Metric[]): number | null {
  const a = ms.filter((m) => m.kind === "approval");
  return a.length ? a.filter((m) => m.ok).length / a.length : null;
}

export const clearMetrics = () => setState((s) => ({ ...s, metrics: [] }));
export const allMetrics = () => getState().metrics;

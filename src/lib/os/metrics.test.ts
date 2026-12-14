import { approvalRate, percentile, summarize } from "./metrics";
import type { Metric } from "./store";

const m = (p: Partial<Metric>): Metric => ({
  id: "x",
  kind: "chat",
  label: "",
  ok: true,
  ms: 0,
  at: 0,
  ...p,
});

test("success rate and average per agent", () => {
  const [s] = summarize(
    [m({ agent: "Kelly", ms: 100 }), m({ agent: "Kelly", ms: 300, ok: false })],
    (x) => x.agent!,
  );
  expect(s!.count).toBe(2);
  expect(s!.successRate).toBe(0.5);
  expect(s!.avgMs).toBe(200);
});
test("slowest 5% is the 95th percentile", () => {
  const xs = Array.from({ length: 100 }, (_, i) => i + 1);
  expect(percentile(xs, 95)).toBe(95);
  expect(percentile([], 95)).toBe(0);
});
test("approval rate counts only approve/reject decisions", () => {
  expect(
    approvalRate([
      m({ kind: "approval", ok: true }),
      m({ kind: "approval", ok: false }),
      m({ kind: "chat" }),
    ]),
  ).toBe(0.5);
  expect(approvalRate([m({ kind: "chat" })])).toBeNull();
});

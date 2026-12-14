import { describe, expect, it } from "vitest";
import { normalizeTask, parseTaskEvaluation, transitionTask } from "./task-core";
import type { Task } from "./store";

const task: Task = {
  id: "task-1",
  title: "Prepare report",
  done: false,
  status: "queued",
  executionEnabled: true,
  acceptanceCriteria: ["Include two cited findings"],
  at: 1,
};

describe("task lifecycle core", () => {
  it("migrates existing checklist tasks and resets interrupted execution", () => {
    expect(normalizeTask({ id: "old", title: "Reminder", done: false, at: 1 })).toMatchObject({
      status: "queued",
      executionEnabled: false,
    });
    expect(
      normalizeTask({
        id: "interrupted",
        title: "Research",
        done: false,
        started: true,
        status: "executing",
        at: 1,
      }),
    ).toMatchObject({
      status: "queued",
      executionEnabled: true,
      acceptanceCriteria: ["Provide a verifiable result for: Research"],
    });
  });

  it("only completes a task after all criteria have exact evidence in the work", () => {
    const raw = JSON.stringify({
      decision: "complete",
      checks: [
        {
          criterion: "Include two cited findings",
          pass: true,
          evidence: "Finding one: source https://example.com",
        },
      ],
      feedback: "",
    });
    expect(
      parseTaskEvaluation(raw, task.acceptanceCriteria!, "Finding one: source https://example.com")
        ?.passed,
    ).toBe(true);
    expect(
      parseTaskEvaluation(
        raw,
        task.acceptanceCriteria!,
        "The report is done, but no findings are shown.",
      )?.passed,
    ).toBe(false);
  });

  it("rejects invalid state transitions and synchronizes the legacy done flag", () => {
    expect(transitionTask(task, "completed")?.done).toBe(true);
    expect(transitionTask(task, "evaluating")).toBeNull();
    expect(transitionTask({ ...task, status: "completed", done: true }, "queued")?.done).toBe(
      false,
    );
  });
});

test("evaluation evidence tolerates markdown, whitespace and ellipses but not invention", () => {
  const work = "**Finding one:** CareZone   tracks medications.\nSource https://example.com/a";
  const criteria = ["Include a sourced finding"];
  const raw = (evidence: string, criterion = criteria[0]) =>
    JSON.stringify({
      decision: "continue",
      checks: [{ criterion, pass: true, evidence }],
      feedback: "",
    });
  expect(
    parseTaskEvaluation(
      raw("Finding one: CareZone tracks medications ... https://example.com/a"),
      criteria,
      work,
    )?.passed,
  ).toBe(true);
  expect(parseTaskEvaluation(raw("CareZone tracks prescriptions"), criteria, work)?.passed).toBe(
    false,
  );
  expect(
    parseTaskEvaluation(
      raw("CareZone tracks medications", "Has a finding (reworded)"),
      criteria,
      work,
    )?.passed,
  ).toBe(true);
});

test("evaluator JSON with a raw line break inside the evidence is still read", () => {
  const raw =
    '{"decision":"complete","checks":[{"criterion":"List apps","pass":true,"evidence":"CareZone\nCaring Village"}],"feedback":""}';
  expect(parseTaskEvaluation(raw, ["List apps"], "CareZone\nCaring Village")?.passed).toBe(true);
});

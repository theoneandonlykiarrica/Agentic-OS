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

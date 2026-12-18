import { TOOL_PREFIX, ask, publishTaskReport, registerTaskRunner } from "./runtime";
import { trace } from "./trace";
import { modelForChecker, streamChat } from "./llm";
import { routeIntent } from "./router-intent";
import { getState, setState, uid, type Task, type TaskStatus } from "./store";
import { parseTaskEvaluation, taskCanRun, transitionTask } from "./task-core";

const MAX_ATTEMPTS = 3;
const activeTasks = new Set<string>();
const cancelledTasks = new Set<string>();
const taskControllers = new Map<string, AbortController>();

function updateTask(taskId: string, patch: Partial<Task>) {
  setState((state) => ({
    ...state,
    tasks: state.tasks.map((task) => (task.id === taskId ? { ...task, ...patch } : task)),
  }));
}

function moveTask(taskId: string, status: TaskStatus, patch: Partial<Task> = {}) {
  const before = getTask(taskId);
  setState((state) => ({
    ...state,
    tasks: state.tasks.map((task) => {
      if (task.id !== taskId) return task;
      return transitionTask(task, status, patch) ?? task;
    }),
  }));
  const after = getTask(taskId);
  if (before && after && before.status !== after.status)
    trace({
      kind: "task",
      agent: taskAgent(after),
      taskId,
      message: `"${after.title}" ${before.status} → ${after.status}`,
      detail: patch.error || patch.progress,
    });
}

/** Posts background task progress into the agent's chat so the work is visible. */
function postUpdate(task: Task, content: string) {
  const agent = taskAgent(task);
  setState((state) => ({
    ...state,
    chats: {
      ...state.chats,
      [agent]: [
        ...(state.chats[agent] ?? []),
        { id: uid(), role: "assistant", content, at: Date.now() },
      ],
    },
  }));
}

function stepPosition(task: Task) {
  if (!task.parentId) return undefined;
  const parent = getTask(task.parentId);
  const steps = getState()
    .tasks.filter((t) => t.parentId === task.parentId)
    .sort((a, b) => a.at - b.at);
  return { parent, index: steps.findIndex((t) => t.id === task.id) + 1, total: steps.length };
}

// The final step of a task whose deliverable is a Notion page that hasn't been published yet.
function notionPagePending(task: Task) {
  const step = stepPosition(task);
  if (step && step.index !== step.total) return false;
  const spec = [
    task.title,
    task.objective,
    task.deliverable,
    ...(task.acceptanceCriteria ?? []),
  ].join(" ");
  return /notion/i.test(spec) && !getTask(task.parentId ?? task.id)?.deliverableUrl;
}

// A step whose deliverable is a Notion page only passes once the page actually exists.
function missingNotionPage(task: Task) {
  if (!notionPagePending(task)) return "";
  trace({
    kind: "notion",
    agent: task.agent,
    taskId: task.id,
    message: `"${task.title}" not complete: no Notion page was published`,
  });
  return "No Notion page was created, so this is not done. Emit one notion_create_page action now, in a fence labelled exactly action, with the complete report (all findings and source links) in params.body.";
}

// Agent narration ("Let me search…", "What would you like to do next?") that doesn't belong in a report.
const CHATTER =
  /^\s*(?:\*\*)?(?:let(?:'s| me| us)|i(?:'ll| will| am going to)|now that|upon reviewing|to (?:research|compare|complete|gather)|here(?:'s| is) (?:the updated plan|what i)|please (?:let me know|wait)|what would you like|would you like|shall i|should i|the acceptance criteria|the findings from this step|step \d+(?:\/\d+)? (?:is )?(?:complete|done))/i;

const proseOf = (text: string) =>
  text
    .replace(/```[\s\S]*?(?:```|$)/g, "")
    .split("\n\n")
    .filter((p) => p.trim() && !p.startsWith(TOOL_PREFIX) && !CHATTER.test(p))
    .join("\n\n")
    .trim();

// "Publish a comparison report of X to Notion" → "Comparison report of X".
export const reportTitle = (title: string) => {
  const t = title
    .replace(
      /^\s*(?:(?:research|publish|create|write|compile|produce|prepare)(?:\s+and)?\s+)+(?:an?\s+|the\s+)?/i,
      "",
    )
    .replace(/\s+(?:to|in|on|as a)\s+(?:a\s+)?notion(?:\s+page)?\s*\.?$/i, "")
    .trim();
  return t ? t[0]!.toUpperCase() + t.slice(1) : title;
};

// Builds the Notion report from every step's verified findings and publishes it.
async function publishFindings(task: Task) {
  const root = getTask(task.parentId ?? task.id) ?? task;
  const steps = task.parentId
    ? getState()
        .tasks.filter((t) => t.parentId === task.parentId)
        .sort((a, b) => a.at - b.at)
    : [task];
  // The final step's verified write-up is the report; earlier steps are only used if it's thin.
  const finalReport = proseOf(steps.at(-1)?.result ?? "");
  const sections =
    finalReport.length >= 600
      ? [finalReport]
      : steps
          .map((s) => [s.title, proseOf(s.result ?? "")] as const)
          .filter(([, text]) => text)
          .map(([title, text]) => (steps.length > 1 ? `## ${title}\n\n${text}` : text));
  const urls = [
    ...new Set(steps.flatMap((s) => (s.result ?? "").match(/https?:\/\/[^\s)\]>"'`]+/g) ?? [])),
  ];
  const body = [
    ...sections,
    urls.length ? `## Sources\n\n${urls.map((u) => `- ${u}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return publishTaskReport(taskAgent(task), task.id, reportTitle(root.title), body);
}

function getTask(taskId: string) {
  return getState().tasks.find((task) => task.id === taskId);
}

function isCancelled(taskId: string) {
  return cancelledTasks.has(taskId) || getTask(taskId)?.status === "cancelled";
}

function taskAgent(task: Task) {
  return task.agent ?? routeIntent(task.objective || task.title);
}

function assignmentPrompt(task: Task, attempt: number, feedback: string, context: string) {
  const step = stepPosition(task);
  const finalStage = !step || step.index === step.total;
  return [
    step
      ? `This is step ${step.index} of ${step.total} toward the overall goal: ${step.parent?.objective || step.parent?.title || "the assignment"}. Do only this step now.`
      : "",
    `Task objective: ${task.objective || task.title}`,
    task.constraints?.length ? `Constraints:\n- ${task.constraints.join("\n- ")}` : "",
    task.deliverable ? `Expected deliverable: ${task.deliverable}` : "",
    `Acceptance criteria:\n- ${(task.acceptanceCriteria ?? []).join("\n- ")}`,
    context ? `Work completed so far:\n${context.slice(-12_000)}` : "",
    attempt > 1 ? `Evaluator feedback from the previous attempt:\n${feedback}` : "",
    finalStage
      ? getState().settings.autonomousResearch
        ? "If the deliverable is a Notion page, write the complete report as plain text in your reply (all findings, details and source links). It is published to Notion for you once verified, so do not send a notion_create_page action. Do not use placeholder text or image URLs you have not verified."
        : "If the deliverable is a Notion page, publish it exactly once with notion_create_page and put the complete report (all findings, details and source links) in params.body. Do not use placeholder text or image URLs you have not verified."
      : "Do not publish to Notion or produce the final deliverable in this step. Write this step's findings in full in your reply so the next step can use them.",
    "If you need information, emit the action block now instead of saying you will look it up.",
    'State prices, ratings, reviews, dates and statistics only when a lookup result or source contains them; otherwise write "not found in sources".',
    "Work on the assignment now. Follow the existing approval process for any action that requires approval. Report concrete results and evidence for each acceptance criterion. Do not claim completion without evidence.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function evaluate(task: Task, work: string) {
  const criteria = task.acceptanceCriteria ?? [];
  const agent = taskAgent(task);
  const state = getState();
  const request = JSON.stringify({
    objective: task.objective || task.title,
    criteria,
    // The app publishes verified report text itself, so the page can't exist before this check.
    ...(state.settings.autonomousResearch && notionPagePending(task)
      ? {
          note: "After this check passes, the app publishes the report text from the work to Notion. For criteria about creating or publishing the Notion page, pass them when the work contains the complete report; do not require a page link.",
        }
      : {}),
    work: work.slice(-18_000),
  });
  const callEvaluator = (history: { role: "user" | "assistant"; content: string }[]) =>
    streamChat({
      url: state.settings.ollamaUrl,
      model: modelForChecker(state.settings, agent),
      system:
        'You are an independent acceptance evaluator. Evaluate only the supplied work against the exact criteria. A claim that something is done is not evidence. Return exactly one check per supplied criterion, in the same order, copying the criterion text exactly; do not add criteria of your own. For each criterion, quote a short exact substring (under 150 characters, on one line) from the supplied work as evidence; if none supports it, mark it false. Do not invent evidence. Return only JSON with shape {"decision":"complete"|"continue"|"blocked","checks":[{"criterion":"exact criterion","pass":true|false,"evidence":"exact quote or empty"}],"feedback":"specific next action or blocker"}. Use complete only when every criterion has direct evidence.',
      history,
      onToken: () => {},
      track: { kind: "eval", agent, label: "Task acceptance" },
    });
  let raw = await callEvaluator([{ role: "user", content: request }]);
  let result = parseTaskEvaluation(raw, criteria, work);
  for (let retry = 0; !result && retry < 2; retry += 1) {
    raw = await callEvaluator([
      { role: "user", content: request },
      { role: "assistant", content: raw },
      {
        role: "user",
        content:
          "That was not valid JSON. Reply again with only the JSON object, keeping each evidence quote under 150 characters, on one line, and without double quotes inside it.",
      },
    ]);
    result = parseTaskEvaluation(raw, criteria, work);
  }
  trace({
    kind: "eval",
    agent,
    taskId: task.id,
    message: result
      ? `"${task.title}" ${result.passed ? "passed" : "not passed"}: ${result.checks.filter((c) => c.pass).length}/${criteria.length} criteria with evidence (evaluator: ${result.decision})`
      : `"${task.title}" evaluator returned invalid JSON`,
    detail: result
      ? [
          result.feedback,
          ...result.checks.map(
            (c) => `${c.pass ? "✓" : "✗"} ${c.criterion}${c.evidence ? ` — "${c.evidence}"` : ""}`,
          ),
        ]
          .filter(Boolean)
          .join("\n")
      : raw.slice(0, 1000),
  });
  return result;
}

async function continueUntilTerminal(
  task: Task,
  initialWork: string,
  initialFeedback = "",
  priorContext = "",
): Promise<TaskStatus> {
  const taskId = task.id;
  const startingAttempts = task.attempts ?? 0;
  let work = initialWork;
  let feedback = initialFeedback;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (isCancelled(taskId)) return "cancelled";
    const current = getTask(taskId);
    if (!current) return "failed";
    if (current.status === "evaluating")
      moveTask(taskId, "executing", {
        progress: `Continuing after evaluation (attempt ${attempt + 1} of ${MAX_ATTEMPTS}).`,
      });
    updateTask(taskId, {
      attempts: startingAttempts + attempt,
      started: true,
      error: "",
    });

    const approvalIds = new Set(getState().approvals.map((approval) => approval.id));
    const controller = taskControllers.get(taskId);
    const transcript: string[] = [];
    const response = await ask(
      taskAgent(task),
      assignmentPrompt(task, attempt, feedback, [priorContext, work].filter(Boolean).join("\n\n")),
      {
        from: "Task Manager",
        taskExecution: true,
        taskId,
        transcript,
        ...(controller ? { signal: controller.signal } : {}),
      },
    );
    if (isCancelled(taskId)) return "cancelled";
    if (/I can't reach your local model at/i.test(response.content)) {
      moveTask(taskId, "failed", {
        result: response.content,
        error: "The local model could not be reached.",
        progress: "Execution failed before evaluation.",
      });
      return "failed";
    }

    // Include tool results from every hop, not just the final reply, so evidence isn't lost.
    work = [work, transcript.length ? transcript.join("\n\n") : response.content]
      .filter(Boolean)
      .join("\n\n");
    const pending = getState().approvals.filter(
      (approval) => !approvalIds.has(approval.id) && approval.status === "pending",
    );
    if (pending.length) {
      const approvalList = pending.map((approval) => approval.summary).join("; ");
      moveTask(taskId, "blocked", {
        result: work,
        error: `Waiting for your approval: ${approvalList}`,
        progress: "Execution paused at an approval checkpoint.",
      });
      return "blocked";
    }

    moveTask(taskId, "evaluating", {
      result: work,
      progress: `Evaluating acceptance criteria (attempt ${attempt} of ${MAX_ATTEMPTS}).`,
    });
    let result;
    try {
      result = await evaluate(task, work);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      moveTask(taskId, "failed", {
        error: `Acceptance evaluation failed: ${message}`,
        progress: "Could not verify the task; it was not marked complete.",
      });
      return "failed";
    }
    if (isCancelled(taskId)) return "cancelled";
    if (!result) {
      if (attempt < MAX_ATTEMPTS) {
        feedback =
          "Your work could not be verified. Restate your findings with the evidence for each criterion.";
        continue;
      }
      moveTask(taskId, "failed", {
        error: "The evaluator returned invalid structured output.",
        progress: "Could not verify the task; it was not marked complete.",
      });
      return "failed";
    }
    let missingPage = result.passed ? missingNotionPage(getTask(taskId) ?? task) : "";
    if (missingPage && (await publishFindings(getTask(taskId) ?? task))) missingPage = "";
    if (result.passed && !missingPage) {
      moveTask(taskId, "completed", {
        result: work,
        progress: "All acceptance criteria passed with evidence from the work.",
        error: "",
      });
      return "completed";
    }
    if (result.decision === "blocked" && !missingPage) {
      moveTask(taskId, "blocked", {
        result: work,
        error: result.feedback || "The evaluator found an unresolved blocker.",
        progress: "Execution paused for human input.",
      });
      return "blocked";
    }
    if (attempt === MAX_ATTEMPTS) {
      moveTask(taskId, "failed", {
        result: work,
        error:
          missingPage ||
          result.feedback ||
          "Acceptance criteria were not met within the attempt limit.",
        progress: "Stopped after the bounded continuation limit.",
      });
      return "failed";
    }
    feedback =
      missingPage || result.feedback || "Address every criterion that lacks direct evidence.";
  }
  return "failed";
}

async function runLeaf(task: Task, priorContext = ""): Promise<TaskStatus> {
  if (!task.acceptanceCriteria?.length) {
    moveTask(task.id, "blocked", {
      error: "Add explicit acceptance criteria before execution.",
      progress: "Waiting for acceptance criteria.",
    });
    return "blocked";
  }
  if (task.status === "queued")
    moveTask(task.id, "planning", { progress: "Reviewing assignment." });
  if (isCancelled(task.id)) return "cancelled";
  const latest = getTask(task.id);
  if (latest?.status === "planning")
    moveTask(task.id, "executing", { progress: "Executing the assignment." });
  return continueUntilTerminal(task, task.result ?? "", "", priorContext);
}

async function runParent(task: Task): Promise<TaskStatus> {
  if (!task.acceptanceCriteria?.length) {
    moveTask(task.id, "blocked", {
      error: "Add explicit acceptance criteria before execution.",
      progress: "Waiting for acceptance criteria.",
    });
    return "blocked";
  }
  moveTask(task.id, "planning", { progress: "Preparing the assigned work and subtasks." });
  if (isCancelled(task.id)) return "cancelled";
  moveTask(task.id, "executing", {
    progress: "Subtasks created and assigned; delegated tasks executing.",
  });

  const allChildren = () =>
    getState()
      .tasks.filter((child) => child.parentId === task.id)
      .sort((a, b) => a.at - b.at);
  while (allChildren().some((child) => child.status !== "completed")) {
    if (isCancelled(task.id)) return "cancelled";
    const ready = allChildren().filter((child) => {
      if (child.status === "completed") return false;
      const latestTasks = getState().tasks;
      return (child.dependsOn ?? []).every((dependencyId) =>
        latestTasks.some(
          (dependency) => dependency.id === dependencyId && dependency.status === "completed",
        ),
      );
    });
    if (!ready.length) {
      const pending = allChildren().find((child) => child.status !== "completed");
      moveTask(task.id, "blocked", {
        error: `Subtask "${pending?.title ?? "unknown"}" is waiting for an incomplete dependency.`,
        progress: "Waiting for a prerequisite subtask.",
      });
      return "blocked";
    }
    const controller = taskControllers.get(task.id);
    const results = await Promise.all(
      ready.map(async (child) => {
        if (controller) taskControllers.set(child.id, controller);
        try {
          const earlier = allChildren()
            .filter((c) => c.status === "completed" && c.id !== child.id)
            .map((c) => `Step: ${c.title}\n${(c.result ?? "").slice(-4_000)}`)
            .join("\n\n");
          return await runLeaf(child, earlier);
        } finally {
          if (controller) taskControllers.delete(child.id);
        }
      }),
    );
    for (let i = 0; i < ready.length; i += 1) {
      const child = ready[i]!;
      const result = results[i]!;
      if (result !== "completed") {
        moveTask(task.id, result === "failed" ? "failed" : "blocked", {
          error: `Subtask "${child.title}" is ${result}. ${getTask(child.id)?.error ?? ""}`.trim(),
          progress: "Parent task paused because a subtask is not complete.",
        });
        return result === "failed" ? "failed" : "blocked";
      }
      updateTask(task.id, { progress: `Delegated result received: ${child.title}` });
      const done = allChildren();
      postUpdate(
        task,
        `Step ${done.findIndex((c) => c.id === child.id) + 1}/${done.length} done for "${task.title}": ${child.title}`,
      );
    }
  }

  const completedChildren = getState().tasks.filter((child) => child.parentId === task.id);
  const childWork = completedChildren
    .map((child) => `Subtask: ${child.title}\n${child.result ?? ""}`)
    .join("\n\n");
  moveTask(task.id, "evaluating", {
    result: childWork,
    progress: "Parent execution resumed; results evaluated and synthesized.",
  });
  let initialEvaluation;
  try {
    initialEvaluation = await evaluate(task, childWork);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    moveTask(task.id, "failed", {
      error: `Acceptance evaluation failed: ${message}`,
      progress: "Could not verify the parent task; it was not marked complete.",
    });
    return "failed";
  }
  if (!initialEvaluation) {
    moveTask(task.id, "failed", {
      error: "The evaluator returned invalid structured output.",
      progress: "Could not verify the parent task; it was not marked complete.",
    });
    return "failed";
  }
  let parentMissingPage = initialEvaluation.passed ? missingNotionPage(task) : "";
  if (parentMissingPage && (await publishFindings(getTask(task.id) ?? task)))
    parentMissingPage = "";
  if (initialEvaluation.passed && !parentMissingPage) {
    moveTask(task.id, "completed", {
      progress: "Acceptance criteria validated; final deliverable produced.",
      error: "",
    });
    return "completed";
  }
  if (initialEvaluation.decision === "blocked" && !parentMissingPage) {
    moveTask(task.id, "blocked", {
      error: initialEvaluation.feedback || "The evaluator found an unresolved blocker.",
      progress: "Parent task paused for human input.",
    });
    return "blocked";
  }
  return continueUntilTerminal(task, childWork, parentMissingPage || initialEvaluation.feedback);
}

async function runTaskInternal(task: Task): Promise<TaskStatus> {
  const hasChildren = getState().tasks.some((child) => child.parentId === task.id);
  return hasChildren ? runParent(task) : runLeaf(task);
}

export async function runTask(taskId: string): Promise<TaskStatus> {
  if (activeTasks.has(taskId)) return "executing";
  const task = getTask(taskId);
  if (!task || task.status !== "queued") return task?.status ?? "failed";
  const unmetDependencies = (task.dependsOn ?? []).filter(
    (dependencyId) =>
      !getState().tasks.some(
        (dependency) => dependency.id === dependencyId && dependency.status === "completed",
      ),
  );
  if (unmetDependencies.length) {
    moveTask(taskId, "blocked", {
      error: "Waiting for prerequisite task(s) to complete.",
      progress: "Execution paused until its dependencies are complete.",
    });
    return "blocked";
  }
  const taskIds = new Set([
    taskId,
    ...getState()
      .tasks.filter((item) => item.parentId === taskId)
      .map((item) => item.id),
  ]);
  const pendingApprovals = getState().approvals.filter(
    (approval) => approval.taskId && taskIds.has(approval.taskId) && approval.status === "pending",
  );
  if (pendingApprovals.length) {
    moveTask(taskId, "blocked", {
      error: `Waiting for your approval: ${pendingApprovals.map((approval) => approval.summary).join("; ")}`,
      progress: "Execution paused at an approval checkpoint.",
    });
    return "blocked";
  }
  activeTasks.add(taskId);
  cancelledTasks.delete(taskId);
  const controller = new AbortController();
  taskControllers.set(taskId, controller);
  const steps = getState().tasks.filter((item) => item.parentId === taskId).length;
  postUpdate(task, `Started working on "${task.title}"${steps ? ` (${steps} steps)` : ""}.`);
  try {
    const status = await runTaskInternal(task);
    reportOutcome(taskId, status);
    return status;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const current = getTask(taskId);
    if (current && !["cancelled", "completed"].includes(current.status)) {
      moveTask(taskId, "failed", {
        error: message,
        progress: "Execution stopped after an unexpected error.",
      });
    }
    return getTask(taskId)?.status ?? "failed";
  } finally {
    activeTasks.delete(taskId);
    cancelledTasks.delete(taskId);
    for (const [id, activeController] of taskControllers) {
      if (activeController === controller) taskControllers.delete(id);
    }
  }
}

function reportOutcome(taskId: string, status: TaskStatus) {
  const task = getTask(taskId);
  if (!task || status === "cancelled") return;
  if (status === "completed") {
    const finalReply = (task.result ?? "")
      .split("\n\n")
      .filter((p) => !p.startsWith("[tool result]"));
    const excerpt = finalReply.join("\n\n").slice(-1_500);
    postUpdate(
      task,
      [
        `Finished "${task.title}".`,
        task.deliverableUrl && task.deliverableUrl !== "published"
          ? `Notion page: ${task.deliverableUrl}`
          : "",
        excerpt,
      ]
        .filter(Boolean)
        .join("\n\n"),
    );
  } else if (status === "failed" || status === "blocked") {
    postUpdate(
      task,
      `"${task.title}" is ${status}: ${task.error || task.progress || "no details"}. Open Tasks to retry or unblock it.`,
    );
  }
}

export function runReadyTasks(now = Date.now()) {
  const state = getState();
  const ready = state.tasks.filter((task) => taskCanRun(task, state.tasks, now));
  for (const task of ready) void runTask(task.id);
  return ready.length;
}

export function cancelTask(taskId: string) {
  const task = getTask(taskId);
  if (!task) return;
  const descendants = getState().tasks.filter((item) => item.parentId === taskId);
  for (const descendant of descendants) {
    cancelledTasks.add(descendant.id);
    moveTask(descendant.id, "cancelled", { progress: "Cancelled with the parent task." });
  }
  cancelledTasks.add(taskId);
  taskControllers.get(taskId)?.abort();
  moveTask(taskId, "cancelled", {
    error: "",
    progress: "Cancelled by the user.",
  });
}

export async function retryTask(taskId: string): Promise<TaskStatus> {
  const task = getTask(taskId);
  if (!task || !["blocked", "failed", "cancelled"].includes(task.status)) {
    return task?.status ?? "failed";
  }
  cancelledTasks.delete(taskId);
  moveTask(taskId, "queued", {
    error: "",
    progress: "Queued for another execution attempt.",
    executionEnabled: true,
  });
  for (const child of getState().tasks.filter((item) => item.parentId === taskId)) {
    if (["blocked", "failed", "cancelled"].includes(child.status))
      moveTask(child.id, "queued", { error: "", progress: "Queued for retry." });
  }
  return runTask(taskId);
}

registerTaskRunner(runTask);

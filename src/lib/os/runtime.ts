// Orchestrator: sends a message to an agent, streams the reply, and routes action
// blocks through the configured approval or autonomous-research policy.
import { AGENTS, buildSystemPrompt, getAgent, sanitizeAgentReply, type AgentId } from "./agents";
import { modelForAgent, streamChat } from "./llm";
import { parseBlocks } from "./parse";
import {
  addLessons,
  getState,
  mergeProject,
  setState,
  uid,
  setAgentStatus,
  type Approval,
  type Msg,
} from "./store";
import { isLowRiskWrite, isRead, shouldAutoRunRead } from "./actions";
import { execute } from "./executors";
import { startThread } from "./collab";
import { NO_PROACTIVE_MESSAGE } from "./proactive";
import { record, timed } from "./metrics";
import { buildSkillContext } from "./skills";
import { isEmailReadRequest, recentEmailQuery } from "./email-workflow";
import { buildSharedConversationMemory } from "./memory";
import { trace } from "./trace";
import {
  mergeNotionActions,
  notionUrlFrom,
  prepareNotionParams,
  sourceUrls,
  withSources,
} from "./notion-deliverable";
import {
  CONTINUE_NUDGE,
  INVALID_BLOCK_NUDGE,
  NOTION_REPORT_NUDGE,
  needsContinuation,
} from "./continuation";

const timedExecute = async (a: Parameters<typeof execute>[0]) => {
  const r = await timed(
    { kind: "tool", agent: a.agent, label: a.type },
    () => execute(a),
    (r) => r.ok,
  );
  if (!r.ok)
    trace({
      kind: "tool",
      agent: a.agent,
      message: `${a.type} failed: ${a.summary}`,
      detail: r.result,
    });
  return r;
};

// task-manager registers its runner here so a new plan starts immediately instead of
// waiting for the 20-second scheduler tick (avoids an import cycle).
let taskRunner: ((taskId: string) => unknown) | undefined;
export function registerTaskRunner(run: (taskId: string) => unknown) {
  taskRunner = run;
}

function addEmailReadResult(agent: AgentId, result: { ok: boolean; result: string }) {
  const reply: Msg = {
    id: uid(),
    role: "assistant",
    content: result.ok
      ? `Here are the recent emails returned by Gmail:\n\n${result.result}`
      : `I couldn't read your inbox: ${result.result || "The Gmail request failed without an error message."}`,
    at: Date.now(),
  };
  setState((s) => ({
    ...s,
    chats: { ...s.chats, [agent]: [...(s.chats[agent] ?? []), reply] },
  }));
  return reply;
}

/** Record your approve/reject decision so Performance can show how often agents propose the right thing. */
export function learnFromReject(a: Approval) {
  setState((s) => ({
    ...s,
    lessons: addLessons(s.lessons ?? [], a.agent, [
      `The user rejected "${a.summary}" (${a.type}). Ask or confirm details before proposing something like that again.`,
    ]),
  }));
}
export function recordDecision(a: Approval, approved: boolean) {
  record({ kind: "approval", agent: a.agent, label: a.type, ok: approved, ms: Date.now() - a.at });
}

const MAX_HOPS = 2; // stops agents from looping on each other
const activeAgents = new Map<AgentId, number>();
export const isAgentBusy = (agentId: AgentId) => (activeAgents.get(agentId) ?? 0) > 0;

type AskOptions = {
  onToken?: (t: string) => void;
  from?: string;
  hop?: number;
  depth?: number;
  proactive?: boolean;
  taskExecution?: boolean;
  taskId?: string;
  signal?: AbortSignal;
  /** Task execution keeps its own turn history so the assignment survives tool-result hops. */
  scratch?: { role: "user" | "assistant"; content: string }[];
  /** Collects every tool result and reply produced while answering (used as task evidence). */
  transcript?: string[];
  nudges?: number;
};

export async function ask(agentId: AgentId, text: string, opts: AskOptions = {}): Promise<Msg> {
  activeAgents.set(agentId, (activeAgents.get(agentId) ?? 0) + 1);
  setAgentStatus(agentId, "busy", text.slice(0, 80));
  try {
    return await askInner(agentId, text, opts);
  } finally {
    const count = (activeAgents.get(agentId) ?? 1) - 1;
    if (count > 0) activeAgents.set(agentId, count);
    else {
      activeAgents.delete(agentId);
      setAgentStatus(agentId, "available", "Ready");
    }
  }
}

async function askInner(agentId: AgentId, text: string, opts: AskOptions = {}): Promise<Msg> {
  const agent = getAgent(agentId)!;
  const st = getState();
  const hop = opts.hop ?? 0;
  const request =
    opts.proactive && !text.startsWith(TOOL_PREFIX)
      ? "Consider whether there is one genuinely useful, specific thing to bring up now. Do not manufacture a reason to message."
      : text;
  const userMsg: Msg = {
    id: uid(),
    role: "user",
    content: opts.from ? `[from ${opts.from}] ${request}` : request,
    at: Date.now(),
  };
  const history = opts.taskExecution
    ? [...(st.chats[agentId] ?? []).slice(-10), ...(opts.scratch ?? []), userMsg].slice(-30)
    : [...(st.chats[agentId] ?? []), userMsg].slice(-30);
  if (text.startsWith(TOOL_PREFIX)) opts.transcript?.push(text);
  const conversationMemory = buildSharedConversationMemory(st, agentId, text);
  const sys =
    buildSystemPrompt(
      agent,
      `${st.settings.userName ? "Name: " + st.settings.userName + "\n" : ""}${st.profile}`,
      st.guardrails,
      (st.lessons ?? []).filter((l) => l.agent === agent.id).map((l) => l.text),
      conversationMemory,
    ) +
    `\nOpen tasks: ${
      st.tasks
        .filter((t) => !t.done)
        .map((t) => t.title)
        .slice(0, 10)
        .join("; ") || "none"
    }` +
    (agentId === "Kelly"
      ? `\nProjects you track: ${
          (st.projects ?? [])
            .slice(0, 12)
            .map((p) => `${p.name} [${p.status}] ${p.stack} - next: ${p.next.join(", ")}`)
            .join("; ") || "none yet"
        }`
      : "") +
    `\nPending approvals from you: ${
      st.approvals
        .filter((a) => a.status === "pending" && a.agent === agentId)
        .map((a) => a.summary)
        .join("; ") || "none"
    }` +
    (opts.from === "Team" ? "" : buildSkillContext(st.skills ?? [], agentId, text)) +
    (opts.from === "Team"
      ? `\nTEAM CHAT:
This is the user's personal space to talk with the team, not automatically a work assignment. Respond naturally to casual conversation, be open to non-work topics, and do not force a task, project, or specialty onto the exchange. If the user asks for a team activity, join in and help make it fun and turn-based.`
      : `\n\nWORK CONTINUATION:
If this task has multiple stages, keep working in the background, consult teammates by handoff for expertise, and report only meaningful progress.
NOTION DELIVERABLES:
This agent's Notion workspace page ID is ${st.notionAgentPages?.[agentId] ?? "not set"}.
Autonomous research is ${st.settings.autonomousResearch ? "enabled" : "disabled"}.
When the user requests a durable deliverable, use notion_create_page with source links and concise findings.
FACTS: State prices, ratings, reviews, dates and statistics only when a lookup result or source you read contains them, and cite that source. If no lookup returned it, write "not found in sources" instead of guessing. Do not publish incidental chat replies. When enabled, public web lookups and requested Notion pages run automatically; when disabled, they follow the normal approval settings. For research, use public web lookups; if specialist help is needed, hand off to Cookie or Kelly.`);
  const prompt = opts.proactive
    ? `\nPROACTIVE IDLE CHECK-IN:
The user has been idle in this chat. Start a conversation only if you have a concrete, timely, genuinely useful follow-up, question, or idea grounded in the conversation or saved project context. Avoid generic greetings, invented progress, and repeating old suggestions. You may do read-only public web research with web_search or read_url when it materially improves the message. Do not create tasks, plans, notes, projects, reminders, calendar events, approvals, or messages outside this chat. Do not send emails, make changes, or hand off work. If there is no useful message to share, reply exactly ${NO_PROACTIVE_MESSAGE}.`
    : "";
  if (!opts.from && !opts.proactive)
    setState((s) => ({
      ...s,
      chats: { ...s.chats, [agentId]: [...(s.chats[agentId] ?? []), userMsg] },
    }));

  if (agentId === "Keisha" && !opts.from && !opts.proactive && isEmailReadRequest(text)) {
    const action = {
      agent: agentId,
      type: "gmail_read_recent",
      summary: "Read up to three recent inbox messages",
      params: { query: recentEmailQuery(text), maxResults: 3 },
    };
    if (st.settings.autoRead) {
      const result = await timedExecute(action);
      return addEmailReadResult(agentId, result);
    }

    const reply: Msg = {
      id: uid(),
      role: "assistant",
      content: "Auto-read is off. Approve the inbox-read request to retrieve your recent emails.",
      at: Date.now(),
    };
    setState((s) => ({
      ...s,
      chats: { ...s.chats, [agentId]: [...(s.chats[agentId] ?? []), reply] },
      approvals: [{ ...action, id: uid(), status: "pending", at: Date.now() }, ...s.approvals],
    }));
    return reply;
  }

  let raw: string;
  const model = modelForAgent(st.settings, agentId);
  try {
    raw = await streamChat({
      url: st.settings.ollamaUrl,
      model,
      system: sys + prompt,
      history: history.map(({ role, content }) => ({ role, content })),
      onToken: opts.onToken ?? (() => {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
      track: { kind: "chat", agent: agentId, label: "Reply" },
    });
  } catch (e) {
    trace({
      kind: "error",
      agent: agentId,
      message: `Local model unreachable (${model})`,
      detail: (e as Error).message,
    });
    raw = `I can't reach your local model at **${st.settings.ollamaUrl}** (${(e as Error).message}).\n\nStart it with \`ollama serve\` and \`ollama pull ${model}\`, then check **Settings**.`;
  }
  const parsed = parseBlocks(raw);
  const allowed = parsed.actions.filter(
    (a) =>
      (agent.actions as string[]).includes(a.type) &&
      (!opts.proactive || a.type === "web_search" || a.type === "read_url"),
  );
  const depth = opts.depth ?? 0;
  // A new plan becomes a task that does the research itself; don't also run this turn's lookups.
  const plansWillRun =
    !opts.proactive && !opts.taskExecution && parsed.plans.length > 0 && !!taskRunner;
  const autoEligible = allowed.filter(
    (a) =>
      opts.proactive ||
      shouldAutoRunRead(a.type, st.settings.autoRead, st.settings.autonomousResearch),
  );
  const auto = depth < 3 && !plansWillRun ? autoEligible : [];
  // Past the lookup limit, auto-run lookups are dropped instead of piling into Approvals and stalling the task.
  const skippedLookups = !opts.proactive && depth >= 3 && !plansWillRun ? autoEligible : [];
  if (skippedLookups.length)
    trace({
      kind: "tool",
      agent: agentId,
      taskId: opts.taskId,
      message: `Skipped ${skippedLookups.length} lookup(s) past the per-turn limit`,
      detail: skippedLookups.map((a) => a.summary).join("; "),
    });
  const notionActions =
    !opts.proactive && st.settings.autonomousResearch
      ? allowed.filter((a) => a.type === "notion_create_page")
      : [];
  const notionAction =
    notionActions.length > 1 ? mergeNotionActions(notionActions) : notionActions[0];
  const notionDestination = st.notionAgentPages?.[agentId] || st.settings.notionParentId;
  const lowRisk =
    !opts.proactive && st.settings.autonomousResearch
      ? allowed.filter((a) => isLowRiskWrite(a.type))
      : [];
  const queued = opts.proactive
    ? []
    : allowed.filter(
        (a) =>
          !auto.includes(a) &&
          !skippedLookups.includes(a) &&
          !notionActions.includes(a) &&
          !lowRisk.includes(a),
      );
  const unresolvedRead = queued.some((a) => isRead(a.type));
  const task = opts.taskId ? st.tasks.find((t) => t.id === opts.taskId) : undefined;
  const rootTask = task?.parentId ? st.tasks.find((t) => t.id === task.parentId) : task;
  const lastStep = task?.parentId
    ? st.tasks
        .filter((t) => t.parentId === task.parentId)
        .sort((a, b) => a.at - b.at)
        .at(-1)
    : undefined;
  const notionBlocked = !notionAction
    ? ""
    : plansWillRun
      ? "Notion publishing will happen once, when the planned task reaches its final step."
      : task?.parentId && lastStep?.id !== task.id
        ? "Notion publishing is reserved for the final step of this task. Write this step's findings in your reply instead."
        : rootTask?.deliverableUrl
          ? `This task's Notion page was already published (${rootTask.deliverableUrl}). Do not publish it again.`
          : "";
  const shouldPublishNotion =
    !!notionAction &&
    !!notionDestination &&
    !notionBlocked &&
    !auto.length &&
    !unresolvedRead &&
    parsed.handoffs.length === 0;
  let notionResult = "";
  let notionRejected = false;
  if (shouldPublishNotion) {
    const prepared = prepareNotionParams(notionAction.params, parsed.text);
    if (!prepared.ok) {
      notionRejected = true;
      notionResult = `${TOOL_PREFIX} ${notionAction.summary} (notion_create_page) FAILED:\n${prepared.reason}`;
      trace({
        kind: "notion",
        agent: agentId,
        taskId: opts.taskId,
        message: `Rejected thin page body: ${notionAction.summary}`,
        detail: prepared.reason,
      });
    } else {
      const r = await timedExecute({
        agent: agentId,
        type: notionAction.type,
        summary: notionAction.summary,
        params: {
          ...prepared.params,
          body: withSources(
            String(prepared.params["body"]),
            sourceUrls([...history.map((m) => m.content), ...(opts.transcript ?? [])].join("\n")),
          ),
          parentId: notionDestination,
        },
      });
      notionResult = `${TOOL_PREFIX} ${notionAction.summary} (notion_create_page)${r.ok ? "" : " FAILED"}:\n${r.result}`;
      const url = r.ok ? notionUrlFrom(r.result) : undefined;
      if (r.ok && rootTask)
        setState((s) => ({
          ...s,
          tasks: s.tasks.map((t) =>
            t.id === rootTask.id ? { ...t, deliverableUrl: url ?? "published" } : t,
          ),
        }));
      trace({
        kind: "notion",
        agent: agentId,
        taskId: opts.taskId,
        message: r.ok
          ? `Published "${String(prepared.params["title"] || notionAction.summary)}"${prepared.repaired ? " (body filled from the agent's findings)" : ""}`
          : `Failed: ${notionAction.summary}`,
        detail: r.result,
      });
    }
  } else if (notionAction && !auto.length) {
    trace({
      kind: "notion",
      agent: agentId,
      taskId: opts.taskId,
      message: `Skipped: ${notionAction.summary}`,
      detail:
        notionBlocked ||
        (!notionDestination
          ? "No Notion destination configured."
          : "Waiting for lookups or handoffs."),
    });
  }
  if (
    opts.proactive &&
    (parsed.text.trim() === NO_PROACTIVE_MESSAGE || !parsed.text.trim()) &&
    auto.length === 0
  )
    return { id: uid(), role: "assistant", content: "", at: Date.now() } satisfies Msg;
  const lowRiskResults: string[] = [];
  for (const a of lowRisk) {
    const r = await timedExecute({
      agent: agentId,
      type: a.type,
      summary: a.summary,
      params: a.params,
    });
    lowRiskResults.push(
      `${TOOL_PREFIX} ${a.summary} (${a.type})${r.ok ? "" : " FAILED"}:\n${r.result}`,
    );
    trace({
      kind: "tool",
      agent: agentId,
      taskId: opts.taskId,
      message: `${r.ok ? "Ran" : "Failed"} without approval: ${a.summary}`,
      detail: r.result,
    });
  }
  const publishNotice =
    notionAction && !notionDestination && !auto.length
      ? "Notion publishing was skipped because no destination is configured. Add an agent workspace page or default parent page in Settings."
      : notionBlocked && !auto.length
        ? notionBlocked
        : notionAction && !shouldPublishNotion && !notionRejected && !auto.length
          ? "Notion publishing was deferred until pending lookups or teammate handoffs are complete."
          : "";
  const reply: Msg = {
    id: uid(),
    role: "assistant",
    content: [
      sanitizeAgentReply(
        parsed.text ||
          (parsed.invalidBlocks
            ? "I couldn't format that request properly. Please ask me again."
            : opts.proactive
              ? ""
              : "(proposed actions below)"),
        agentId,
      ),
      ...lowRiskResults,
      notionResult,
      publishNotice,
      skippedLookups.length
        ? `Lookup limit reached for this turn, so ${skippedLookups.length} more lookup${skippedLookups.length === 1 ? " was" : "s were"} skipped. Findings above come from the lookups already run.`
        : "",
      plansWillRun && !opts.from
        ? "I'm working through this plan in the background and will post progress here (see Tasks)."
        : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    at: Date.now(),
  };

  opts.transcript?.push(reply.content);
  const startedTasks: string[] = [];
  setState((s) => ({
    ...s,
    chats: opts.from ? s.chats : { ...s.chats, [agentId]: [...(s.chats[agentId] ?? []), reply] },
    approvals: [
      ...queued.map((a) => ({
        id: uid(),
        agent: agentId,
        ...(opts.taskId ? { taskId: opts.taskId } : {}),
        type: a.type,
        summary: a.summary,
        params: a.params,
        status: "pending" as const,
        at: Date.now(),
      })),
      ...s.approvals,
    ],
    notes: opts.proactive
      ? s.notes
      : [
          ...parsed.notes.map((n) => ({
            id: uid(),
            agent: agentId,
            title: n.title,
            body: n.body,
            at: Date.now(),
          })),
          ...s.notes,
        ],
    lessons: opts.proactive ? s.lessons : addLessons(s.lessons ?? [], agentId, parsed.lessons),
    tasks:
      opts.proactive || opts.taskExecution
        ? s.tasks
        : [
            ...parsed.plans.flatMap((plan) => {
              const parentId = uid();
              // Small models copy plan examples without criteria; derive one instead of blocking the task.
              const criteria = plan.acceptanceCriteria.length
                ? plan.acceptanceCriteria
                : plan.goal || plan.steps.length
                  ? [
                      `Provide a complete, evidence-backed result for: ${plan.goal || plan.steps.join("; ")}`,
                    ]
                  : [];
              const deliverableCriteria =
                plan.deliverable &&
                !criteria.some((criterion) =>
                  criterion.toLowerCase().includes(plan.deliverable.toLowerCase()),
                )
                  ? [...criteria, `Produce the requested deliverable: ${plan.deliverable}`]
                  : criteria;
              const childIds = plan.steps.map(() => uid());
              if (deliverableCriteria.length) startedTasks.push(parentId);
              const parent = {
                id: parentId,
                title: plan.goal || "Agent assignment",
                objective: plan.goal,
                agent: agentId,
                done: false,
                status: deliverableCriteria.length ? ("queued" as const) : ("blocked" as const),
                executionEnabled: deliverableCriteria.length > 0,
                acceptanceCriteria: deliverableCriteria,
                constraints: plan.constraints,
                deliverable: plan.deliverable,
                progress: deliverableCriteria.length
                  ? "Assignment received; waiting to execute."
                  : "Add explicit acceptance criteria before execution.",
                ...(!deliverableCriteria.length
                  ? { error: "Acceptance criteria are required for autonomous execution." }
                  : {}),
                at: Date.now(),
              };
              const children = plan.steps.map((step, index) => ({
                id: childIds[index]!,
                title: step,
                objective: step,
                agent: agentId,
                done: false,
                status: "queued" as const,
                executionEnabled: false,
                parentId,
                dependsOn: index > 0 ? [childIds[index - 1]!] : [],
                acceptanceCriteria: [`Complete this step and provide verifiable evidence: ${step}`],
                at: Date.now(),
              }));
              return [parent, ...children];
            }),
            ...s.tasks,
          ],
    projects: opts.proactive
      ? s.projects
      : parsed.projects.reduce((l, p) => mergeProject(l, p, uid()), s.projects ?? []),
    log: opts.from
      ? [
          { id: uid(), from: agent.name, to: opts.from, content: parsed.text, at: Date.now() },
          ...s.log,
        ]
      : s.log,
  }));

  // Handoffs open a real staff conversation: the teammate answers as a separate agent,
  // they go back and forth, and the result comes back to this chat.
  if (hop < MAX_HOPS && !opts.from && !opts.proactive) {
    for (const h of parsed.handoffs) {
      const target = AGENTS.find(
        (a) => a.id === h.to.toLowerCase() || a.name.toLowerCase() === h.to.toLowerCase(),
      );
      if (!target || target.id === agentId) continue;
      startThread({
        title: h.message.split("\n")[0]!.slice(0, 80) || `${agent.name} × ${target.name}`,
        starter: agentId,
        participants: [agentId, target.id],
        opening: h.message,
      });
    }
  }
  if (plansWillRun && startedTasks.length)
    setTimeout(() => startedTasks.forEach((id) => void taskRunner?.(id)), 0);
  for (const h of parsed.handoffs)
    trace({ kind: "handoff", agent: agentId, message: `Handed off to ${h.to}`, detail: h.message });

  const next = (extra: Partial<AskOptions>): AskOptions => ({
    ...opts,
    depth: depth + 1,
    ...(opts.taskExecution
      ? {
          scratch: [
            ...(opts.scratch ?? []),
            { role: "user" as const, content: userMsg.content },
            { role: "assistant" as const, content: raw },
          ],
        }
      : {}),
    ...extra,
  });
  // Lookups run now and their results go straight back to the agent (max 3 rounds).
  if (auto.length && depth < 3) {
    const results = await Promise.all(
      auto.map(async (a) => {
        const r = await timedExecute({
          agent: agentId,
          type: a.type,
          summary: a.summary,
          params: a.params,
        });
        return `${TOOL_PREFIX} ${a.summary} (${a.type})${r.ok ? "" : " FAILED"}:\n${r.result}`;
      }),
    );
    if (notionAction)
      results.push(
        `${TOOL_PREFIX} Notion publishing deferred: finish the pending research lookups, then submit the final deliverable.`,
      );
    return ask(agentId, results.join("\n\n"), next({}));
  }
  const nudges = opts.nudges ?? 0;
  const canNudge =
    depth < 3 && nudges < 2 && !opts.proactive && opts.from !== "Team" && !plansWillRun;
  if (canNudge && notionRejected) {
    trace({
      kind: "continue",
      agent: agentId,
      taskId: opts.taskId,
      message: "Asked for the full report after a thin Notion body",
    });
    return ask(agentId, notionResult, next({ nudges: nudges + 1 }));
  }
  if (canNudge && parsed.invalidBlocks && !parsed.actions.length && !parsed.handoffs.length) {
    trace({
      kind: "continue",
      agent: agentId,
      taskId: opts.taskId,
      message: "Asked to resend an action block that was not valid JSON",
    });
    const reportInstead =
      !!opts.taskId && st.settings.autonomousResearch && /notion_create_page/.test(text);
    return ask(
      agentId,
      `${TOOL_PREFIX} ${reportInstead ? NOTION_REPORT_NUDGE : INVALID_BLOCK_NUDGE}`,
      next({ nudges: nudges + 1 }),
    );
  }
  if (
    canNudge &&
    (opts.taskExecution || text.startsWith(TOOL_PREFIX)) &&
    needsContinuation(parsed)
  ) {
    trace({
      kind: "continue",
      agent: agentId,
      taskId: opts.taskId,
      message: "Nudged: promised work without an action block",
      detail: parsed.text.slice(0, 500),
    });
    return ask(agentId, `${TOOL_PREFIX} ${CONTINUE_NUDGE}`, next({ nudges: nudges + 1 }));
  }
  return reply;
}

export const TOOL_PREFIX = "[tool result]";

/** Publishes a verified task report written in prose, so a final step doesn't depend on the model emitting long JSON. */
export async function publishTaskReport(
  agentId: AgentId,
  taskId: string,
  title: string,
  body: string,
): Promise<boolean> {
  const st = getState();
  const task = st.tasks.find((t) => t.id === taskId);
  const root = task?.parentId ? st.tasks.find((t) => t.id === task.parentId) : task;
  const destination = st.notionAgentPages?.[agentId] || st.settings.notionParentId;
  // With no page set in Settings, the server falls back to NOTION_PARENT_PAGE_ID from .env.
  if (!root || root.deliverableUrl || !st.settings.autonomousResearch) return false;
  const prepared = prepareNotionParams({ title, body }, "");
  if (!prepared.ok) {
    trace({ kind: "notion", agent: agentId, taskId, message: `Rejected thin report: ${title}` });
    return false;
  }
  const r = await timedExecute({
    agent: agentId,
    type: "notion_create_page",
    summary: `Publish "${title}"`,
    params: { ...prepared.params, ...(destination ? { parentId: destination } : {}) },
  });
  trace({
    kind: "notion",
    agent: agentId,
    taskId,
    message: r.ok ? `Published "${title}" from the verified task findings` : `Failed: ${title}`,
    detail: r.result,
  });
  if (!r.ok) return false;
  const url = notionUrlFrom(r.result) ?? "published";
  setState((s) => ({
    ...s,
    tasks: s.tasks.map((t) => (t.id === root.id ? { ...t, deliverableUrl: url } : t)),
  }));
  return true;
}

/** Called after you approve an action: runs it and tells the agent how it went. */
export async function runApproved(a: Approval) {
  const r = await timedExecute(a);
  const toolResult = `${TOOL_PREFIX} ${a.summary} (${a.type})${r.ok ? "" : " FAILED"}:\n${r.result}`;
  if (a.taskId)
    setState((state) => ({
      ...state,
      tasks: state.tasks.map((task) =>
        task.id === a.taskId
          ? {
              ...task,
              result: [task.result, toolResult].filter(Boolean).join("\n\n"),
              progress: "Approved action completed; ready to resume evaluation.",
            }
          : task,
      ),
    }));
  if (a.type === "gmail_read_recent") {
    addEmailReadResult(a.agent, r);
    return r;
  }
  void ask(
    a.agent,
    toolResult,
    a.taskId ? { from: "Task Manager", taskExecution: true, taskId: a.taskId } : {},
  );
  return r;
}

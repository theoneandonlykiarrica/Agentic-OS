// Staff conversations. Every turn is a separate call for ONE agent, using only that agent's
// persona, tools and view of the thread. Agents never share a prompt or speak for each other.
import { AGENTS, buildSystemPrompt, getAgent, sanitizeAgentReply, type AgentId } from "./agents";
import { modelForAgent, streamChat } from "./llm";
import { parseBlocks } from "./parse";
import {
  addLessons,
  appendTeamChat,
  getState,
  setAgentStatus,
  setState,
  uid,
  type Thread,
  type ThreadMsg,
} from "./store";
import {
  agentTurns,
  canFinish,
  coordinatorFor,
  isTeamStatusRequest,
  MAX_TURNS,
  nextSpeaker,
  parseProseAssignments,
  stripDone,
} from "./collab-core";
import { isLowRiskWrite, isRead, shouldAutoRunRead } from "./actions";
import { execute } from "./executors";
import { buildSkillContext } from "./skills";
import { buildSharedConversationMemory } from "./memory";
import {
  mergeNotionActions,
  prepareNotionParams,
  sourceUrls,
  withSources,
} from "./notion-deliverable";
import { trace } from "./trace";
import { asksForDirection, needsContinuation } from "./continuation";

const running = new Set<string>();
const resumeRequested = new Set<string>();
const cancelled = new Set<string>();
const controllers = new Map<string, AbortController>();
const nameOf = (id: AgentId | "you") =>
  id === "you" ? getState().settings.userName || "Kiarrica" : (getAgent(id)?.name ?? id);
const findAgent = (n: string) =>
  AGENTS.find((a) => a.id === n.toLowerCase() || a.name.toLowerCase() === n.toLowerCase());
const getThread = (id: string) => getState().threads.find((t) => t.id === id);

function patch(id: string, fn: (t: Thread) => Thread) {
  setState((s) => ({ ...s, threads: s.threads.map((t) => (t.id === id ? fn(t) : t)) }));
}

export function deleteThread(id: string) {
  const thread = getThread(id);
  if (!thread) return;
  if (running.has(id)) {
    cancelled.add(id);
    controllers.get(id)?.abort();
  }
  setState((s) => ({ ...s, threads: s.threads.filter((t) => t.id !== id) }));
}

function fallbackWorkPackage(agent: AgentId, statusRequest = false) {
  if (statusRequest)
    return "Report your own factual status on the named project using only evidence in your available chat history and this huddle. State completed work, remaining work, and blockers. If there is no evidence, say you have no verifiable update. Do not infer or invent work.";
  const workPackages: Partial<Record<AgentId, string>> = {
    Kelly:
      "Assess technical and product-claim accuracy, privacy, consent, accessibility, integration constraints, and adoption barriers relevant to the assignment.",
    Stanley:
      "Research the relevant audiences and evidence quality; distinguish users, decision-makers, and payers where applicable, and flag unsupported claims.",
    Keisha:
      "Identify relevant organizations, practical partnership or pilot routes, and useful alternatives or competitors related to the assignment.",
    Tyrone:
      "Develop practical communication, content, and audience-reach recommendations grounded in the assignment's evidence.",
    Cookie:
      "Research the broader market and alternatives, then identify the most decision-relevant findings for the coordinator.",
  };
  return (
    workPackages[agent] ??
    "Contribute the most relevant findings from your role to the assignment, using evidence and noting uncertainty."
  );
}

function explicitlyRequestedWorkers(t: Thread, coordinator: AgentId | null) {
  const requested: AgentId[] = [];
  for (const message of t.messages.filter((item) => item.from === "you").slice(-3)) {
    for (const agent of AGENTS) {
      if (agent.id === coordinator || requested.includes(agent.id)) continue;
      const nameMatch = new RegExp(`\\b${agent.name}\\b`, "i").exec(message.content);
      if (!nameMatch) continue;
      const context = message.content.slice(
        Math.max(0, nameMatch.index - 140),
        nameMatch.index + agent.name.length + 180,
      );
      if (
        /\b(?:research|verif\w*|review|audit|complete|revisit|redo|correct|check|investigate|need\w*|missing|not)\b/i.test(
          context,
        )
      )
        requested.push(agent.id);
    }
  }
  return requested;
}

export function startThread(o: {
  title: string;
  kind?: "social" | "activity";
  origin?: "team";
  starter: AgentId | "you";
  participants: AgentId[];
  opening: string;
}): string {
  const id = uid();
  const t: Thread = {
    id,
    title: o.title.slice(0, 120),
    ...(o.kind ? { kind: o.kind } : {}),
    ...(o.origin ? { origin: o.origin } : {}),
    starter: o.starter,
    participants: [...new Set(o.participants)],
    messages: [{ id: uid(), from: o.starter, content: o.opening, at: Date.now() }],
    status: "active",
    at: Date.now(),
  };
  setState((s) => ({ ...s, threads: [t, ...s.threads].slice(0, 200) }));
  void runThread(id);
  return id;
}

/** You jump into a staff conversation; it picks back up. */
export function joinThread(id: string, text: string) {
  patch(id, (t) => ({
    ...t,
    status: "active",
    messages: [...t.messages, { id: uid(), from: "you", content: text, at: Date.now() }],
  }));
  if (running.has(id)) resumeRequested.add(id);
  void runThread(id);
}

type TeamContext = { board: string; findings: string; myTask?: string | undefined };

async function agentTurn(
  t: Thread,
  me: AgentId,
  alreadyAssigned: AgentId[],
  fallbackTask?: string,
  forceFinalization = false,
  allowFinalization = true,
  signal?: AbortSignal,
  team?: TeamContext,
): Promise<{ msg: ThreadMsg; askedTo?: AgentId; assignedTask?: string }> {
  const agent = getAgent(me)!;
  const st = getState();
  const others = t.participants.filter((p) => p !== me).map(nameOf);
  const coordinator = coordinatorFor(t);
  const statusRequest = t.messages.some(
    (message) => message.from === "you" && isTeamStatusRequest(message.content),
  );
  const assignment =
    t.kind === "activity"
      ? `\n\nTEAM CHALLENGE "${t.title}" with ${others.join(", ") || "your teammates"}.
This is friendly personal play, not a work assignment. ${coordinator ? nameOf(coordinator) : agent.name} coordinates: propose simple rules, split everyone into two balanced teams, and keep a visible score. Take turns by handing off to one teammate at a time; each player contributes to their team's turn. Keep rounds short, playful, and inclusive. Let the user adjust the rules or judge close calls. The coordinator announces the result and ends with ${"[DONE]"}.
Speak ONLY as ${agent.name}. No tools, work plans, project suggestions, or persistent notes in an activity.`
      : t.kind === "social"
        ? `\n\nTEAM SOCIAL CHAT with ${others.join(", ") || "your teammates"}.
This is a personal conversation, not work. Be warm, curious, and natural; talk about everyday interests, humor, and life without forcing the conversation toward anyone's job or specialty. ${coordinator ? nameOf(coordinator) : agent.name} coordinates turns through brief handoffs when inviting another teammate. The coordinator can suggest a low-pressure activity if it fits, but don't turn this into a work plan.
Speak ONLY as ${agent.name}. No tools, work plans, project suggestions, or persistent notes in social chat.`
        : statusRequest
          ? `\n\nTEAM PROJECT STATUS REQUEST "${t.title}" with ${others.join(", ") || "your teammates"}.
This is a request to collect accurate status updates, not to invent or start project work.
Speak ONLY as ${agent.name}. Use only concrete work explicitly present in your own recent chat history, user-authored messages, or completed tool results in this thread. Other agents' summaries are unverified: never attribute their work or claims to yourself, and label their status as unverified unless they confirm it in their own update. Never claim that you researched, analyzed, completed, or decided something unless that evidence is present. If no reliable status is available, say clearly that you have no verifiable update in the available history. Distinguish completed work, work in progress, next step, and blocker; omit categories with no evidence.
${coordinator ? nameOf(coordinator) : agent.name} coordinates. The coordinator asks each selected teammate once for their own evidence-based update, then summarizes only what was reported and identifies gaps without filling them in. Do not create a plan, propose a calendar or Notion setup, take on new work, use tools, or emit action, plan, project, note, or lesson blocks. The coordinator may use one handoff at a time only to request a teammate's status.`
          : `\n\nSTAFF ASSIGNMENT "${t.title}" with ${others.join(", ") || "your teammates"}${t.starter === "you" ? ", started by the user" : ""}.
The active assignment is the user's request in this thread. Stay on it; ignore unrelated profile themes and do not introduce AI ethics, AI agents, or software topics unless the assignment calls for them.
Speak ONLY as ${agent.name}. The coordinator is ${coordinator ? nameOf(coordinator) : agent.name}; only that person assigns work or delegates.
If you are the coordinator, your first message is the team plan everyone follows. Put each teammate on its own line as "Name: task", ordered so later work builds on earlier findings (for example audiences before messaging), then hand off to the first teammate. After each report, hand off to the next teammate and name the earlier findings they should build on. Finally synthesize every report. Do not make teammates repeat the plan or each other's work.
If you are not the coordinator, work only on the task assigned to you. Read the TEAM BOARD and TEAMMATES' FINDINGS: build on what teammates already found and credit them by name, research only what your task still needs, and never repeat their work, re-plan, or re-delegate.
The coordinator must assign each teammate at most once in this huddle. Already assigned: ${alreadyAssigned.map(nameOf).join(", ") || "none"}.
Use lookups for your assignment when useful, then base your report on the returned results. Include concrete findings, proposals, and source links where relevant. State prices, ratings, reviews, dates and statistics only when a lookup result or source contains them; otherwise write "not found in sources". Keep coordination messages short; a research report may be up to 350 words.
SOURCE DEPTH: Do not stop after a search or with a bare reference list. Open promising result URLs with read_url, compare at least two relevant sources when available, distinguish verified facts from claims, and report concrete conclusions with links.
Workers report findings in this thread and must not create Notion pages. The coordinator publishes one consolidated Notion page only after all work and handoffs are complete, then ends with ${"[DONE]"}. Autonomous research is ${st.settings.autonomousResearch ? "enabled" : "disabled"}: web lookups always run automatically; when enabled, notes, reminders, email drafts and that final Notion page also run automatically. Sending, calling, booking, paying and other outward actions still require approval. Never claim a page exists until you receive its tool result.`;
  const sys =
    buildSystemPrompt(
      agent,
      `${st.settings.userName ? "Name: " + st.settings.userName + "\n" : ""}${st.profile}`,
      st.guardrails,
      (st.lessons ?? []).filter((l) => l.agent === agent.id).map((l) => l.text),
      buildSharedConversationMemory(st, me, t.messages.at(-1)?.content ?? ""),
    ) +
    assignment +
    (t.kind || statusRequest
      ? ""
      : buildSkillContext(st.skills ?? [], me, t.messages.map((m) => m.content).join("\n")) +
        `\nNOTION WORKSPACE: ${st.notionAgentPages?.[me] ?? "not set"}.
If you are the coordinator, use this page as parentId for the final consolidated report when configured; otherwise omit parentId to use the default workspace. Workers must only report findings in the thread.`) +
    (fallbackTask
      ? `\n\nAUTOMATIC WORK ASSIGNMENT: ${fallbackTask} Work independently, give concrete findings and source links where relevant, and return them to the coordinator. Do not ask for clarification and do not create a Notion page.`
      : "") +
    (team && me === coordinator && !t.kind && !statusRequest
      ? `\n\nTEAM BOARD (who is doing what, in order):\n${team.board}`
      : "") +
    (forceFinalization
      ? statusRequest
        ? "\n\nFINAL STATUS SYNTHESIS REQUIRED: Gather only the updates actually reported in this thread. Clearly mark unavailable updates and unknowns. Do not invent progress or create a Notion page. End with [DONE]."
        : "\n\nFINAL SYNTHESIS REQUIRED: All selected work packages are complete. Synthesize the thread into the requested deliverable, publish exactly one final Notion page when autonomous research is enabled and a destination is configured, then include [DONE]. Do not delegate or ask questions."
      : "");
  // Own messages = assistant; everyone else's = user, labelled with who said it.
  let history = t.messages.slice(-16).map((m) => ({
    role: m.from === me ? ("assistant" as const) : ("user" as const),
    content: m.from === me ? m.content : `${nameOf(m.from)}: ${m.content}`,
  }));
  // Small models ignore instructions buried in a long system prompt; repeat the assignment last.
  const coordinatorName = coordinator ? nameOf(coordinator) : "The coordinator";
  const myTask = fallbackTask ?? team?.myTask;
  const assignmentLine = myTask
    ? `${coordinatorName} (coordinator) to ${agent.name}: Your assignment: ${myTask} Do it now and report concrete findings with source links.`
    : "";
  if (team && me !== coordinator && !t.kind && !statusRequest) {
    // Workers get one focused brief: the request, who is doing what, and what teammates already found.
    const request = [...t.messages].reverse().find((m) => m.from === "you")?.content ?? t.title;
    history = [
      {
        role: "user" as const,
        content: [
          `The user's request:\n${request.slice(0, 16000)}`,
          `TEAM BOARD (who is doing what, in order):\n${team.board}`,
          team.findings
            ? `TEAMMATES' FINDINGS SO FAR (build on these; do not repeat them):\n${team.findings}`
            : "No teammate has reported yet; you are first, so your findings will guide the others.",
          assignmentLine,
        ]
          .filter(Boolean)
          .join("\n\n---\n\n"),
      },
    ];
  } else if (assignmentLine)
    history = [...history, { role: "user" as const, content: assignmentLine }];
  let raw = "";
  let p: ReturnType<typeof parseBlocks>;
  const readResults: string[] = [];
  let lookupRounds = 0;
  let nudged = false;
  for (;;) {
    if (cancelled.has(t.id)) throw new Error("Staff conversation was deleted.");
    try {
      raw = await streamChat({
        url: st.settings.ollamaUrl,
        model: modelForAgent(st.settings, me),
        system: sys,
        history,
        onToken: () => {},
        ...(signal ? { signal } : {}),
        track: { kind: "staff", agent: me, label: "Staff turn" },
      });
    } catch (e) {
      throw new Error(`Local model unreachable (${(e as Error).message})`);
    }
    if (cancelled.has(t.id)) throw new Error("Staff conversation was deleted.");
    p = parseBlocks(raw.replace(new RegExp(`^\\s*${agent.name}(?: here)?:\\s*`, "i"), ""));
    const allowed =
      t.kind || statusRequest
        ? []
        : p.actions.filter((a) => (agent.actions as string[]).includes(a.type));
    const auto =
      lookupRounds < 3
        ? allowed.filter((a) =>
            shouldAutoRunRead(a.type, st.settings.autoRead, st.settings.autonomousResearch),
          )
        : [];
    if (!auto.length) {
      const work = !t.kind && !statusRequest && !forceFinalization;
      const isCoordinator = me === coordinator;
      const stalled =
        work &&
        !nudged &&
        !p.actions.length &&
        !p.handoffs.length &&
        (!p.text.trim() ||
          (!isCoordinator &&
            !readResults.length &&
            (needsContinuation(p) || asksForDirection(p.text))));
      if (!stalled) break;
      nudged = true;
      const nudge = isCoordinator
        ? "[system] Your reply was empty. If a teammate has not been assigned yet, assign the next one now with a handoff block. If everyone has reported, synthesize their findings into the requested deliverable."
        : `[system] Do not wait or ask for direction. ${fallbackTask ? `Your assignment: ${fallbackTask}` : "Do the task the coordinator assigned you above."} Emit a lookup action now if you need information, otherwise report your concrete findings with source links.`;
      trace({
        kind: "continue",
        agent: me,
        threadId: t.id,
        message: isCoordinator
          ? "Huddle: coordinator reply was empty; asked again"
          : "Huddle: worker stalled; told to do its assignment",
        detail: p.text.slice(0, 500),
      });
      history = [
        ...history,
        { role: "assistant" as const, content: raw },
        { role: "user" as const, content: nudge },
      ];
      continue;
    }

    const results = await Promise.all(
      auto.map(async (a) =>
        execute({ agent: me, type: a.type, summary: a.summary, params: a.params }).then(
          (r) => `[tool result] ${a.summary} (${a.type})${r.ok ? "" : " FAILED"}:\n${r.result}`,
        ),
      ),
    );
    if (cancelled.has(t.id)) throw new Error("Staff conversation was deleted.");
    if (
      st.settings.autonomousResearch &&
      p.actions.some((action) => action.type === "notion_create_page")
    )
      results.push(
        "[tool result] Notion publishing deferred: finish pending lookups first; only the coordinator publishes the final consolidated page.",
      );
    readResults.push(...results);
    history = [
      ...history,
      { role: "assistant" as const, content: raw },
      { role: "user" as const, content: results.join("\n\n") },
    ];
    lookupRounds++;
  }
  const allowed =
    t.kind || statusRequest
      ? []
      : p.actions.filter((a) => (agent.actions as string[]).includes(a.type));
  const auto = allowed.filter((a) =>
    shouldAutoRunRead(a.type, st.settings.autoRead, st.settings.autonomousResearch),
  );
  const notionActions = st.settings.autonomousResearch
    ? allowed.filter((a) => a.type === "notion_create_page")
    : [];
  const notionAction =
    notionActions.length > 1 ? mergeNotionActions(notionActions) : notionActions[0];
  const lowRisk = st.settings.autonomousResearch
    ? allowed.filter((a) => isLowRiskWrite(a.type))
    : [];
  const queued = allowed.filter(
    (a) =>
      !(auto.includes(a) && (lookupRounds < 3 || isRead(a.type))) &&
      !notionActions.includes(a) &&
      !lowRisk.includes(a),
  );
  let askedTo: AgentId | undefined;
  const handoffs = me === coordinator ? p.handoffs : [];
  const handoff = handoffs.find((h) => {
    const target = findAgent(h.to);
    return target && target.id !== me && !alreadyAssigned.includes(target.id);
  });
  if (handoff) {
    const target = findAgent(handoff.to)!;
    askedTo = target.id;
    if (!t.participants.includes(target.id))
      patch(t.id, (x) => ({ ...x, participants: [...x.participants, target.id] }));
  }
  const handoffText = handoff
    ? `@${findAgent(handoff.to)?.name ?? handoff.to} ${handoff.message}`
    : "";
  const finalTurn = allowFinalization && canFinish(t, me, p.text, askedTo);
  const notionDestination = st.notionAgentPages?.[me] || st.settings.notionParentId;
  const shouldPublishNotion =
    !!notionAction &&
    !!notionDestination &&
    finalTurn &&
    !queued.some((action) => isRead(action.type));
  let notionResult = "";
  const alreadyPublished = t.messages.some((m) => /Created Notion page/.test(m.content));
  if (shouldPublishNotion && alreadyPublished) {
    notionResult = "Notion publishing was skipped because this huddle already published its page.";
    trace({
      kind: "notion",
      agent: me,
      threadId: t.id,
      message: `Skipped: ${notionAction.summary}`,
      detail: "Huddle already published a page.",
    });
  } else if (shouldPublishNotion) {
    if (cancelled.has(t.id)) throw new Error("Staff conversation was deleted.");
    // Thin body: fall back to the coordinator's write-up, then to the teammates' reported findings.
    const findings = t.messages
      .filter((m) => m.from !== "you")
      .map((m) => `${nameOf(m.from)}: ${m.content}`)
      .join("\n\n");
    const fromReply = prepareNotionParams(notionAction.params, p.text);
    const prepared = fromReply.ok ? fromReply : prepareNotionParams(notionAction.params, findings);
    if (!prepared.ok) {
      notionResult = `[tool result] ${notionAction.summary} (notion_create_page) FAILED:\n${prepared.reason}`;
      trace({
        kind: "notion",
        agent: me,
        threadId: t.id,
        message: `Rejected thin page body: ${notionAction.summary}`,
        detail: prepared.reason,
      });
    } else {
      const r = await execute({
        agent: me,
        type: notionAction.type,
        summary: notionAction.summary,
        params: {
          ...prepared.params,
          body: withSources(
            String(prepared.params["body"]),
            sourceUrls(
              [...t.messages.map((m) => m.content), ...history.map((h) => h.content), p.text].join(
                "\n",
              ),
            ),
          ),
          parentId: notionDestination,
        },
      });
      notionResult = `[tool result] ${notionAction.summary} (notion_create_page)${r.ok ? "" : " FAILED"}:\n${r.result}`;
      trace({
        kind: "notion",
        agent: me,
        threadId: t.id,
        message: r.ok
          ? `Published "${String(prepared.params["title"] || notionAction.summary)}" from huddle "${t.title}"${prepared.repaired ? " (body filled from findings)" : ""}`
          : `Failed: ${notionAction.summary}`,
        detail: r.result,
      });
    }
  } else if (notionAction) {
    trace({
      kind: "notion",
      agent: me,
      threadId: t.id,
      message: `Skipped: ${notionAction.summary}`,
      detail: !notionDestination
        ? "No Notion destination configured."
        : "Not the coordinator's final turn, or lookups pending.",
    });
  }
  if (cancelled.has(t.id)) throw new Error("Staff conversation was deleted.");
  const lowRiskResults: string[] = [];
  for (const a of lowRisk) {
    const r = await execute({ agent: me, type: a.type, summary: a.summary, params: a.params });
    lowRiskResults.push(
      `[tool result] ${a.summary} (${a.type})${r.ok ? "" : " FAILED"}:\n${r.result}`,
    );
    trace({
      kind: "tool",
      agent: me,
      threadId: t.id,
      message: `${r.ok ? "Ran" : "Failed"} without approval: ${a.summary}`,
      detail: r.result,
    });
  }
  const publicationNotice =
    notionAction && !notionDestination
      ? "Notion publishing was skipped because no destination is configured. Add this coordinator's workspace page or a default parent page in Settings."
      : notionAction && !shouldPublishNotion
        ? !allowFinalization
          ? "Notion publishing was deferred until all selected teammates have completed their work."
          : "Notion publishing was skipped. Only the coordinator can publish one final page after pending lookups are resolved."
        : st.settings.autonomousResearch && finalTurn && !notionAction && !statusRequest
          ? "The huddle is complete, but no Notion page was published because the coordinator did not submit a page action."
          : "";
  const readResultText = readResults.length > 0 ? readResults.join("\n\n") : "";
  const content =
    [
      sanitizeAgentReply(p.text, me),
      handoffText,
      readResultText,
      ...lowRiskResults,
      notionResult,
      publicationNotice,
    ]
      .filter(Boolean)
      .join("\n\n") ||
    (p.invalidBlocks
      ? "I couldn't format that request properly."
      : statusRequest
        ? "I don't have a verifiable status update in the available project history."
        : "(no comment)");
  // Only the coordinator's final Notion page bypasses approvals in autonomous research mode.
  setState((s) => ({
    ...s,
    approvals: [
      ...queued.map((a) => ({
        id: uid(),
        agent: me,
        type: a.type,
        summary: `${a.summary} (from "${t.title}")`,
        params: a.params,
        status: "pending" as const,
        at: Date.now(),
      })),
      ...s.approvals,
    ],
    notes: t.kind
      ? s.notes
      : [
          ...p.notes.map((n) => ({
            id: uid(),
            agent: me,
            title: n.title,
            body: n.body,
            at: Date.now(),
          })),
          ...s.notes,
        ],
    lessons: t.kind ? s.lessons : addLessons(s.lessons ?? [], me, p.lessons),
  }));
  return {
    msg: { id: uid(), from: me, content, at: Date.now() },
    ...(askedTo ? { askedTo } : {}),
    ...(askedTo && handoff?.message ? { assignedTask: handoff.message } : {}),
  };
}

export async function runThread(id: string) {
  if (running.has(id)) return;
  running.add(id);
  const controller = new AbortController();
  controllers.set(id, controller);
  const initialThread = getThread(id);
  if (initialThread)
    initialThread.participants.forEach((agent) =>
      setAgentStatus(agent, "busy", `Staff: ${initialThread.title}`),
    );
  try {
    let askedTo: AgentId | undefined;
    const assigned: AgentId[] = [];
    const startTurns = agentTurns(initialThread!);
    const coordinator = coordinatorFor(initialThread!);
    const requestedWorkers = explicitlyRequestedWorkers(initialThread!, coordinator);
    const previousWorkers = new Set(
      initialThread!.messages
        .slice(0, -1)
        .filter((message) => message.from !== "you" && message.from !== coordinator)
        .filter((message) => !requestedWorkers.includes(message.from as AgentId))
        .map((message) => message.from as AgentId),
    );
    let queuedAssignment: { agent: AgentId; task: string } | undefined;
    const proseAssignments = new Map<AgentId, string>();
    const tasks = new Map<AgentId, { task: string; done: boolean }>();
    const teamFor = (thread: Thread, me: AgentId): TeamContext => {
      const lead = coordinatorFor(thread);
      const board = thread.participants
        .filter((agent) => agent !== lead)
        .map((agent) => {
          const entry = tasks.get(agent);
          const task = entry?.task ?? proseAssignments.get(agent) ?? "not assigned yet";
          const status = !entry
            ? "up next"
            : entry.done
              ? "done"
              : agent === me
                ? "you, working now"
                : "assigned";
          return `- ${nameOf(agent)}: ${task} (${status})`;
        })
        .join("\n");
      const since = thread.messages.map((m) => m.from).lastIndexOf("you");
      const findings = thread.messages
        .slice(since + 1)
        .filter((m) => m.from !== "you" && m.from !== lead && m.from !== me)
        .map((m) => {
          const task = tasks.get(m.from as AgentId)?.task;
          return `${nameOf(m.from)}${task ? ` (${task.slice(0, 140)})` : ""}:\n${m.content.slice(0, 2000)}`;
        })
        .join("\n\n");
      return { board, findings, myTask: tasks.get(me)?.task };
    };
    let forceFinalization = false;
    let finalizationAttempted = false;
    for (;;) {
      const t = getThread(id);
      if (!t || t.status === "done") break;
      if (agentTurns(t) - startTurns >= MAX_TURNS) break;
      const finalizing = forceFinalization;
      const me = finalizing ? coordinatorFor(t) : nextSpeaker(t, askedTo);
      forceFinalization = false;
      if (!me) break;
      const fallbackTask = queuedAssignment?.agent === me ? queuedAssignment.task : undefined;
      queuedAssignment = undefined;
      const currentCoordinator = coordinatorFor(t);
      const allWorkComplete = t.participants.every(
        (agent) =>
          agent === currentCoordinator || assigned.includes(agent) || previousWorkers.has(agent),
      );
      setAgentStatus(me, "busy", `Collaborating: ${t.title}`);
      let r: Awaited<ReturnType<typeof agentTurn>>;
      try {
        r = await agentTurn(
          t,
          me,
          assigned,
          fallbackTask,
          finalizing,
          allWorkComplete,
          controller.signal,
          teamFor(t, me),
        );
      } catch (e) {
        if (cancelled.has(id) || controller.signal.aborted) return;
        patch(id, (x) => ({
          ...x,
          status: "done",
          messages: [
            ...x.messages,
            { id: uid(), from: me, content: `⚠️ ${(e as Error).message}`, at: Date.now() },
          ],
        }));
        return;
      }
      if (cancelled.has(id)) break;
      askedTo = r.askedTo;
      if (me === currentCoordinator && !t.kind) {
        const workers = t.participants
          .filter((agent) => agent !== currentCoordinator)
          .map((agent) => ({ id: agent, name: nameOf(agent) }));
        for (const [agent, task] of parseProseAssignments(r.msg.content, workers))
          if (!proseAssignments.has(agent)) proseAssignments.set(agent, task);
      }
      if (askedTo) {
        assigned.push(askedTo);
        tasks.set(askedTo, {
          task: proseAssignments.get(askedTo) ?? r.assignedTask ?? "the task in the handoff above",
          done: false,
        });
      }
      if (me !== currentCoordinator) {
        const entry = tasks.get(me);
        tasks.set(me, { task: entry?.task ?? fallbackTask ?? "their own findings", done: true });
      }
      const pendingWorkers = t.participants.filter(
        (agent) =>
          agent !== currentCoordinator && !assigned.includes(agent) && !previousWorkers.has(agent),
      );
      const done = canFinish(t, me, r.msg.content, askedTo) && pendingWorkers.length === 0;
      patch(id, (x) => ({
        ...x,
        messages: [...x.messages, { ...r.msg, content: stripDone(r.msg.content) }],
        ...(done ? { status: "done" as const } : {}),
      }));
      if (done) break;
      if (me !== currentCoordinator && pendingWorkers.length === 0) {
        finalizationAttempted = true;
        forceFinalization = true;
        continue;
      }
      if (me === currentCoordinator && !askedTo && !t.kind) {
        const nextWorker = [
          ...requestedWorkers,
          ...proseAssignments.keys(),
          ...t.participants,
        ].find(
          (agent) =>
            t.participants.includes(agent) &&
            agent !== currentCoordinator &&
            !assigned.includes(agent) &&
            !previousWorkers.has(agent),
        );
        if (nextWorker) {
          askedTo = nextWorker;
          assigned.push(nextWorker);
          const statusOnly = t.messages.some(
            (message) => message.from === "you" && isTeamStatusRequest(message.content),
          );
          const task =
            (!statusOnly && proseAssignments.get(nextWorker)) ||
            fallbackWorkPackage(nextWorker, statusOnly);
          queuedAssignment = { agent: nextWorker, task };
          tasks.set(nextWorker, { task, done: false });
          trace({
            kind: "handoff",
            agent: currentCoordinator ?? undefined,
            threadId: t.id,
            message: `Huddle: assigned ${nameOf(nextWorker)}${proseAssignments.has(nextWorker) ? " (from the coordinator's plan)" : " (default work package)"}`,
            detail: task,
          });
          // Make the assignment visible in the thread instead of an empty "(no comment)".
          if (r.msg.content === "(no comment)")
            patch(id, (x) => ({
              ...x,
              messages: x.messages.map((m) =>
                m.id === r.msg.id ? { ...m, content: `@${nameOf(nextWorker)} ${task}` } : m,
              ),
            }));
        } else if (!finalizationAttempted) {
          finalizationAttempted = true;
          forceFinalization = true;
        }
      }
    }
    let t = getThread(id);
    if (!t) return;
    if (t.status !== "done" && coordinator) {
      try {
        const recovery = await agentTurn(
          t,
          coordinator,
          assigned,
          undefined,
          true,
          true,
          controller.signal,
          teamFor(t, coordinator),
        );
        t = getThread(id);
        if (t && !cancelled.has(id)) {
          patch(id, (x) => ({
            ...x,
            status: "done",
            messages: [
              ...x.messages,
              { ...recovery.msg, content: stripDone(recovery.msg.content) },
            ],
          }));
        }
      } catch (e) {
        if (!cancelled.has(id) && !controller.signal.aborted) {
          patch(id, (x) => ({
            ...x,
            status: "done",
            messages: [
              ...x.messages,
              {
                id: uid(),
                from: coordinator,
                content: `⚠️ ${(e as Error).message}`,
                at: Date.now(),
              },
            ],
          }));
        }
      }
    } else {
      patch(id, (x) => ({ ...x, status: "done" }));
    }
    const completedThread = getThread(id);
    if (!completedThread) return;
    // Work assigned in Team chat is coordinated in Staff chatter; report the outcome back to Team chat.
    if (completedThread.origin === "team") {
      const lead = coordinatorFor(completedThread);
      const last = [...completedThread.messages]
        .reverse()
        .find((m) => m.from !== "you" && (m.from === lead || !lead));
      if (last && lead)
        appendTeamChat({
          id: uid(),
          from: lead,
          content: `Update on "${completedThread.title}" from Staff chatter (${completedThread.participants
            .map(nameOf)
            .join(", ")}):\n\n${last.content}`,
          at: Date.now(),
        });
    }
    // Report back to whoever started it, in their own chat with you.
    if (completedThread.starter !== "you") {
      const last = [...completedThread.messages]
        .reverse()
        .find((m) => m.from !== completedThread.starter && m.from !== "you");
      if (last) {
        const starter = completedThread.starter;
        setState((s) => ({
          ...s,
          chats: {
            ...s.chats,
            [starter]: [
              ...(s.chats[starter] ?? []),
              {
                id: uid(),
                role: "assistant" as const,
                content: `I talked it over with ${completedThread.participants
                  .filter((p) => p !== starter)
                  .map(nameOf)
                  .join(
                    ", ",
                  )} ("${completedThread.title}"). ${nameOf(last.from)}: ${last.content}\n\nFull conversation is in Staff chatter.`,
                at: Date.now(),
              },
            ],
          },
        }));
      }
    }
  } finally {
    const thread = getThread(id);
    (thread?.participants ?? initialThread?.participants ?? []).forEach((agent) =>
      setAgentStatus(agent, "available", "Ready"),
    );
    cancelled.delete(id);
    controllers.delete(id);
    running.delete(id);
    if (resumeRequested.delete(id) && getThread(id)?.status === "active") {
      void runThread(id);
    }
  }
}

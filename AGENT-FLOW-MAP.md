# Agent Flow Map: Inputs to Deliverables

This map describes the current agent workflow in the app and a practical way to
divide the Porchlight research brief among the agents. The Porchlight assignments
below are recommendations, not hard-coded routing rules.

## Input to output

| Input | Processing path | Result |
| --- | --- | --- |
| A message in an agent chat | `/agent/$agentId` validates the agent and calls `ask()` in `runtime.ts`. `agents.ts` supplies that agent's persona and allowed actions. | Reply in `state.chats[agent]`; parsed notes, tasks, lessons, and projects update their respective store collections. |
| A message sent from Home/team chat | `index.tsx` calls `ask()` for the selected agent(s). Social/activity requests are classified separately and may open a team thread. | Replies in team chat, or a social/activity thread. |
| A new staff assignment | `/log` collects a topic and at least two participants, then calls `startThread()` in `collab.ts`. | A thread appears in Staff chatter. The first selected agent coordinates a user-started huddle. |
| A handoff block in an agent reply | `runtime.ts` parses the block and starts a staff thread with the sender as coordinator and the named teammate as worker. | A separate, sequential staff conversation; the result is reported back in the starter's chat. |
| A human approval decision | `/approvals` calls `runApproved()` or records a rejection through `runtime.ts`. | Approved actions execute and return a result to the proposing agent; rejected actions can add a lesson. |

Important boundary: prose that says “I delegated this” is not a handoff. A
teammate is called by a valid `handoff` block, or by the app's role-based
fallback when the coordinator omits one. Each staff turn is a separate model
call for one agent; workers do not run in parallel and do not share a single
model prompt.

## Agent work packages for the Porchlight brief

Use the Porchlight product description and complete research brief as shared
starting material. The coordinator should send each worker a distinct task with
the expected output, source/date requirements, and product-safety constraints.

| Agent | Best-fit assignment for this brief | Expected deliverable |
| --- | --- | --- |
| **Cookie (Cookie) — coordinator / generalist** | Break the brief into non-overlapping work packages; own broad market, competitor, and channel research that does not fit another specialist; collect the worker reports and identify contradictions or unsupported claims. | Consolidated report, evidence gaps, contradictions, and prioritized next steps. |
| **Kelly (Kelly) — engineering / architecture** | Check technical and product-claim accuracy: distinguish Ring event context from identity, arrival, or safety verification; assess privacy, consent, integration dependencies, and technical competitor differences. | Product-accuracy and risk review with source links and claims that need verification. |
| **Stanley (Stanley) — learning / evidence review** | Review audience and caregiving-problem evidence for source quality, dates, and whether a finding is a fact, estimate, or interpretation. Flag unsupported statistics and missing perspectives. | Evidence-check table: claim, source/date, confidence/limitations, and follow-up question. |
| **Keisha (Keisha) — executive assistance** | Identify relevant caregiver, aging, disability, and community organizations; outline realistic pilot, feedback, and referral approaches. Do not contact anyone without explicit approval. | Partnership shortlist with relevance, public contact route, suggested ask, and approval-dependent next step. |
| **Tyrone (Tyrone) — writing / editing** | Turn verified findings into plain-language report sections and sample ethical, faceless content concepts without inventing features or making safety guarantees. | Edited report copy and sample content concepts grounded in cited findings. |

These are role-fit suggestions, not claims that every agent is a specialist in
market research. Reassign work if a task is outside an agent's competence, and
ask Cookie to combine only after distinct worker outputs are available.

## Delegation and coordination rules

1. The coordinator turns the assignment into distinct, bounded work packages.
2. The coordinator emits one handoff at a time. If it only describes a
   handoff in prose, the app assigns the next eligible teammate a role-based
   fallback task so the huddle does not stop without worker input. That worker
   responds once, then control returns to the coordinator.
3. Workers receive the thread history with speaker labels, but each call uses
   only that worker's persona, tools, and system prompt. A worker should report
   its own evidence and uncertainties, not repeat the whole plan.
4. The coordinator synthesizes after workers report. If it does not produce a
   final response, the app gives it one explicit finalization turn. A resumed
   thread can be directed to revisit a worker's earlier contribution.
5. Huddles stop after 16 agent turns. Each teammate can be assigned at most
   once in a single run, so reserve additional follow-ups for a later run.

To close the coordination gap, every handoff should specify: **question, scope,
deliverable shape, source standard, and constraints**. For this assignment,
workers should include working URLs and publication dates, separate verified
facts from estimates and recommendations, and say when evidence is unavailable.
The coordinator should not treat an unsourced answer as verified.

## Where results go, and what is not automatic

- Staff replies and thread status are stored in local `state.threads` and shown
  on Staff chatter.
- Deleting a staff conversation removes it from the local store. Deleting an
  active conversation aborts its model request and stops later work; a tool
  action already in progress may still complete.
- A `note` block saves a local note. A `plan` block creates local tasks; a
  `project` block updates the local project list; a `lesson` block stores a
  lesson for that agent.
- Tool actions are checked against the agent's allowed action list. With
  **Autonomous research** enabled, public `web_search` and `read_url` actions
  run automatically, and requested Notion pages can publish automatically.
  Other read actions still follow **Auto-read**; other write actions still wait
  in Approvals.
- In a staff work huddle, workers report in the thread. Only the coordinator
  can publish one final consolidated Notion page after all selected work
  packages are complete. A missing handoff triggers a role-based assignment;
  a missing final response triggers one synthesis retry. If publication fails
  or the coordinator omits the page action, the thread reports that explicitly.
- Disable **Autonomous research** in Settings to return public lookups to the
  separate **Auto-read** preference and require approval for Notion page
  creation. Emails, calls, bookings, payments, and other unrelated writes
  remain approval-gated either way.
- A chat message or staff report is not, by itself, a published deliverable.
- The app runs local-first. Agent chats, threads, notes, tasks, and approvals
  are stored in the browser's local store; connected-service actions use the
  server tool bridge.

## Source map

- Agent roles, tool permissions, and system prompts: [`src/lib/os/agents.ts`](./src/lib/os/agents.ts)
- Individual chat routing, handoffs, and approval queue: [`src/lib/os/runtime.ts`](./src/lib/os/runtime.ts)
- Staff-thread turns, model calls, and result persistence: [`src/lib/os/collab.ts`](./src/lib/os/collab.ts)
- Pure coordinator, speaker-order, and completion rules: [`src/lib/os/collab-core.ts`](./src/lib/os/collab-core.ts)
- Local conversation and deliverable state: [`src/lib/os/store.ts`](./src/lib/os/store.ts)
- Action catalog and read/write classification: [`src/lib/os/actions.ts`](./src/lib/os/actions.ts)
- Agent chat entry point: [`src/routes/agent.$agentId.tsx`](./src/routes/agent.$agentId.tsx)
- Staff huddle entry point and conversation view: [`src/routes/log.tsx`](./src/routes/log.tsx)
- Approval decisions: [`src/routes/approvals.tsx`](./src/routes/approvals.tsx)

## Current automated coverage

The coordination rules are tested in `src/lib/os/collab.test.ts` and
`src/lib/os/collab-limit.test.ts`. The tests added alongside this map cover
agent prompt composition, a coordinator → worker → coordinator handoff, and
the automatic assignment/finalization fallback. They do not test every generic UI primitive or every exported helper;
those would mostly duplicate framework behavior rather than protect app
behavior.

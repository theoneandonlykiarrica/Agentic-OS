<!-- LOVABLE:BEGIN -->

> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.

<!-- LOVABLE:END -->

## Architecture rules

- App is local-first: all user state in `src/lib/os/store.ts` (localStorage) so it runs offline after download; the only server code is the thin tool bridge below.
- Connected services run server-side in `src/server/` via `runTool` (passcode-checked against OWNER_PASSCODE); `providers.ts` picks Lovable gateway or direct provider credentials so the code works outside Lovable.
- Action catalog lives in `src/lib/os/actions.ts`: public web research always auto-runs; other reads use Auto-read. In autonomous research mode, `LOW_RISK_WRITES` (notes, reminders, email drafts) and requested Notion deliverables run unattended; every other write (send, call, book, cancel, pay, MCP) goes through Approvals.
- LLM calls go browser → local Ollama (`src/lib/os/llm.ts`) so models stay on the user's machine; don't route them through a server.
- Agents emit action blocks; `executors.ts` runs approved actions and, when autonomous research is enabled, public lookups and requested Notion deliverables. Other outward-facing writes remain approval-gated.
- Agent definitions live only in `src/lib/os/agents.ts`; UI derives from that list.
- `useStore` caches per state snapshot; select stable references when a selector depends on props.
- MCP Architect (`/mcp-architect`) uses the Lovable AI Gateway server-side when available and falls back to browser → Ollama (`draftMcpLocal`) when offline/self-hosted; prompt and schema live in `src/lib/os/mcp-draft.ts` so both paths match.
- Self-hosted credentials come from `.env` written by `scripts/setup.ts`; Google uses a refresh token exchanged in `providers.ts`, so never require short-lived tokens.
- Staff conversations live in `src/lib/os/collab.ts`: each turn is a separate single-agent model call with only that agent's persona; turn-taking rules are pure in `collab-core.ts`.
- Conversation prompts may retrieve a small, relevant excerpt from any agent chat, team chat, or staff thread via `src/lib/os/memory.ts`; this memory is local-only and bounded.
- `settings.model` is the Ollama default; `settings.agentModels` optionally assigns an installed local model per agent. Route all agent and staff calls through `modelForAgent` in `llm.ts`; task-step evaluation uses `modelForChecker` (`settings.checkerModel`, falling back to the agent model).
- Home team chat recognizes social and activity requests. Social/activity threads use a no-tools, no-work-artifacts prompt; keep their behavior distinct from work huddles.
- Measurement: `metrics.ts` records every model call (via `streamChat` `track`), tool run and approval decision locally; evaluations live in `evals.ts` as cases with pure checks (`scoreOutput`). Add a case there when adding an agent or rule.
- Uploaded documents: text is extracted in the browser (`docs.ts`: pdf.js, mammoth) and stored in IndexedDB; only metadata is in the store. Agents read long files part by part via the `read_document` read action.
- Kelly tracks projects via ```project blocks parsed in `parse.ts` and merged by name (`mergeProject`) into `state.projects`; PRs are read by the `github_pr` read action (public API, optional GITHUB_TOKEN).
- Chat markdown goes through `components/os/Markdown.tsx`, which renders ```mermaid blocks with a lazily imported mermaid (browser-only).
- Workflow observability: `trace.ts` writes a bounded local activity log (`state.events`) for task status changes, evaluator verdicts, continuation nudges, handoffs, tool failures and Notion publish/reject/skip; Performance shows it. Autonomous Notion pages go through `notion-deliverable.ts` (no thin/placeholder bodies; `withSources` appends the URLs returned by web_search/read_url) and publish once, from the final task step or huddle synthesis only.
- Agents emit `plan (→ tasks) and `lesson blocks; lessons live in `state.lessons` (addLessons, 25/agent) and are injected via buildSystemPrompt; rejected approvals add a lesson.

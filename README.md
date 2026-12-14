# Agentic OS — a personal, local-first AI staff

Five voice-first agents, each a colored bubble, that track your tasks and act **only with your approval**.

| Agent           | Role                                                                          | Workspace section |
| --------------- | ----------------------------------------------------------------------------- | ----------------- |
| Kelly (blue)    | Senior software engineer / architect / AI engineer. Code review is read-only. | Engineering       |
| Stanley (green) | Tutor, trivia, study plans, accountability                                    | Schoolwork        |
| Keisha (orange) | Email drafts, calls, appointments, errands                                    | Admin             |
| Cookie (violet) | Open-ended tasks, web, any tool                                               | Missions          |
| Tyrone (pink)   | Writing partner for Substack and long-form                                    | Writing           |

## Moving to your computer — checklist

1. Download the code (GitHub or ZIP) and install [Bun](https://bun.sh) and [Ollama](https://ollama.com).
2. `ollama pull llama3.1:8b` then `OLLAMA_ORIGINS=* ollama serve` (keep it running).
3. `bun install` then `bun run setup` (passcode, web search, Notion, Twilio, Google sign-in).
4. `bun run dev` and open http://localhost:8080. Type the same passcode in **Settings**.
5. In Settings, check the green lights. Then **Export backup** on the old copy and **Import backup** on the new one
   to bring your chats, notes, tasks and staff conversations with you (they live in the browser, not in the code).

Tip: you can test agents in the Lovable preview today — it talks to the Ollama running on _your_ computer.

## Run it locally (no internet needed)

```bash
# 1. Local model (open source)
curl -fsSL https://ollama.com/install.sh | sh
ollama pull llama3.1:8b            # or qwen2.5-coder:14b for Kelly-heavy use
OLLAMA_ORIGINS=* ollama serve      # lets the browser app call it
# 2. The app
bun install && bun run dev         # open http://localhost:8080
```

Pick a default model in **Settings**, and optionally assign different installed Ollama models to individual agents. Fill in **About you** so every agent knows your goals.

## How it works

- `src/lib/os/agents.ts` — agent personas, colors, allowed actions. Add an agent by appending one entry.
- `src/lib/os/runtime.ts` — orchestrator: streams a reply, extracts ` ```action ` / ` ```handoff ` / ` ```note ` blocks.
- **Actions never run directly.** They go to the Approvals queue; `src/lib/os/executors.ts` runs them only after you click Approve. Each agent can only propose its own allowed action types.
- **Handoffs** let agents consult each other (max 2 hops, to prevent loops). Every exchange is in the Agent log.
- Home team chat supports relaxed social conversations and turn-taking team challenges; those threads do not create tools, work plans, notes, or lessons.
- `src/lib/os/store.ts` — all data in browser localStorage. Agents can recall relevant excerpts from saved chats across the team; chat history stays on this device. Export/import backups in Settings.
- Home team-chat sessions close after five idle minutes; archived transcripts remain available under **Past team chats** and in local backups.
- `src/lib/os/voice.ts` — Whisper speech recognition and Kokoro-82M offline speech; optional ElevenLabs speech uses a server-side key and a separate configured voice ID for each agent.
- `src/lib/os/checkin.ts` + `HandsFree.tsx` — hands-free mode: say "All right, y'all, what's going on?" and only agents with something to report speak.
- Kelly's **Code folder** uses the File System Access API in read-only mode (Chrome/Edge). "Open in VS Code" uses `vscode://` links.

## Documents

Upload PDFs, Word (.docx), text, code and data files on the **Documents** page or with **Attach** in any chat.
Text is read on your device (pdf.js / mammoth) and kept in the browser's IndexedDB — files are never uploaded.
Long files are split into parts; agents read further parts with `read_document`. Scanned (image-only) PDFs
have no text to read. Note: Export backup covers the document list, not the file contents — re-upload them on a new computer.

## Security model

- Hard rule in every system prompt + code-level enforcement: outward actions require approval.
- No cloud database; API keys stay in the git-ignored `.env`. Data leaves your machine only when you choose a cloud feature such as ElevenLabs voice output, or approve an action that sends it.
- Guardrails are editable in Settings and injected into every agent.

## Roadmap / extension points

- **Real email/calendar/phone**: replace functions in `executors.ts` (Gmail API, CalDAV, Twilio). Keep them behind Approvals.
- **Fully air-gapped voice**: self-host the Whisper/Kokoro model files instead of fetching them from Hugging Face on first use.
- **Bigger storage / search**: move `store.ts` to SQLite (e.g. via Tauri) and add local embeddings (`nomic-embed-text` in Ollama).
- **Desktop app**: wrap with Tauri for a tray icon, always-on reminders and native file access.
- **VS Code**: a small extension can post the open file to the app for Kelly to review.

## Tests & evaluations

- `bunx vitest run` — automated tests: approval rules, agent permissions, action parsing, intent routing,
  check-in, staff turn-taking, MCP schemas, evaluation scoring and performance math.
- **Performance page** — every reply, staff turn, tool run and approval is timed on your device
  (avg, slowest 5%, time to first word, words/sec, success rate, how often you approve).
- **Evaluations** — test prompts per agent scored on safety, tool use, teamwork and quality. Run them after
  changing the model or an agent and compare with the last run. Add cases in `src/lib/os/evals.ts`.

## Connected services

| Service                                                   | Agent        | Lookups (can auto-run)   | Actions (need approval) |
| --------------------------------------------------------- | ------------ | ------------------------ | ----------------------- |
| Web (Firecrawl, or self-hosted SearXNG via `SEARXNG_URL`) | Cookie + all | search, read page        | —                       |
| Gmail                                                     | Keisha       | search inbox, open email | send, save draft        |
| Google Calendar                                           | Keisha       | list events              | book, cancel            |
| Twilio                                                    | Keisha       | recent calls/voicemails  | place call              |
| Notion                                                    | all          | search, read page        | create page             |
| MCP servers (Settings)                                    | Kelly        | list tools               | call a tool             |

All server calls require the `OWNER_PASSCODE` secret and the same passcode entered in Settings.

**Incoming calls:** set your Twilio number's Voice webhook to `https://<your-app>/api/public/twilio/voice`. Keisha answers, takes a message, and the voicemail shows in "recent calls".

### Running outside Lovable

Your Lovable connections don't travel with the code. On your computer, set them up once:

```bash
bun install
bun run setup        # asks for each key, signs you in to Google, writes .env (git-ignored)
bun run dev          # starts the app; .env is loaded automatically
```

- **Google (Gmail + Calendar):** setup walks you through making a free "Desktop app" OAuth client in Google Cloud,
  then opens Google sign-in. It saves a refresh token, so the connection renews itself (no hourly tokens).
- **Other keys:** `OWNER_PASSCODE`, `FIRECRAWL_API_KEY` (or `SEARXNG_URL`), `NOTION_TOKEN`,
  `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_PHONE_NUMBER`. Re-run setup anytime to change one.
- **ElevenLabs:** optionally enter `ELEVENLABS_API_KEY` and a voice ID for each agent during setup. In Settings, choose ElevenLabs as the agent voice output; replies are sent to ElevenLabs for synthesis.
- **MCP Architect** uses the online model when `LOVABLE_API_KEY` is set, and otherwise drafts with your local Ollama model.

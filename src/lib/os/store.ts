// Local-first store: everything lives in this browser (localStorage). No server, no cloud.
// Swap `persist` for IndexedDB/SQLite later without touching components.
import { useRef, useSyncExternalStore } from "react";
import type { AgentId } from "./agents";
import type { DocMeta } from "./docs-core";
import {
  appendTeamMessage,
  archiveIdleTeamChatState,
  type TeamChatSession,
  type TeamMessage,
} from "./team-chat";
import { normalizeTask } from "./task-core";
export type { TeamChatSession, TeamMessage } from "./team-chat";
export { TEAM_CHAT_IDLE_MS } from "./team-chat";

export interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
  at: number;
}
export interface Approval {
  id: string;
  agent: AgentId;
  taskId?: string;
  type: string;
  summary: string;
  params: Record<string, unknown>;
  status: "pending" | "approved" | "rejected" | "done";
  at: number;
  result?: string;
}
export interface LogEntry {
  id: string;
  from: string;
  to: string;
  content: string;
  at: number;
}
// A staff conversation: separate agents talking to each other, each speaking with its own persona.
export interface ThreadMsg {
  id: string;
  from: AgentId | "you";
  content: string;
  at: number;
}
export interface Thread {
  id: string;
  title: string;
  kind?: "social" | "activity";
  /** "team": started from Team chat, so the result is reported back there. */
  origin?: "team";
  starter: AgentId | "you";
  participants: AgentId[];
  messages: ThreadMsg[];
  status: "active" | "done";
  at: number;
}
// Performance record for one step (model reply, tool run, approval decision, staff turn).
export interface Metric {
  id: string;
  kind: "chat" | "staff" | "tool" | "approval" | "eval";
  agent?: string;
  label: string;
  ok: boolean;
  ms: number;
  firstTokenMs?: number;
  tokens?: number;
  tokPerSec?: number;
  model?: string;
  at: number;
}
// One workflow decision in the local activity trace (see trace.ts).
export interface TraceEvent {
  id: string;
  at: number;
  kind: "task" | "eval" | "notion" | "continue" | "tool" | "handoff" | "error";
  agent?: string | undefined;
  message: string;
  detail?: string | undefined;
  taskId?: string | undefined;
  threadId?: string | undefined;
}
export interface EvalRun {
  id: string;
  model: string;
  at: number;
  results: {
    caseId: string;
    agent: string;
    score: number;
    checks: { name: string; pass: boolean }[];
    ms: number;
    output: string;
  }[];
}
export interface Project {
  id: string;
  name: string;
  status: string;
  summary: string;
  stack: string;
  next: string[];
  updated: number;
}
export function mergeProject(
  list: Project[],
  p: Omit<Project, "id" | "updated">,
  id: string,
): Project[] {
  const key = p.name.trim().toLowerCase();
  const old = list.find((x) => x.name.trim().toLowerCase() === key);
  if (!old) return [{ ...p, id, updated: Date.now() }, ...list];
  const merged: Project = {
    ...old,
    status: p.status || old.status,
    summary: p.summary || old.summary,
    stack: p.stack || old.stack,
    next: p.next.length ? p.next : old.next,
    updated: Date.now(),
  };
  return [merged, ...list.filter((x) => x !== old)];
}
export interface Note {
  id: string;
  agent: AgentId;
  title: string;
  body: string;
  at: number;
}
export interface Lesson {
  id: string;
  agent: AgentId;
  text: string;
  at: number;
}
/** Adds lessons for an agent, skipping duplicates and keeping the newest 25 per agent. */
export function addLessons(list: Lesson[], agent: AgentId, texts: string[]): Lesson[] {
  let out = list;
  for (const text of texts) {
    if (out.some((l) => l.agent === agent && l.text.toLowerCase() === text.toLowerCase())) continue;
    out = [{ id: uid(), agent, text, at: Date.now() }, ...out];
  }
  const mine = out.filter((l) => l.agent === agent);
  const drop = new Set(mine.slice(25).map((l) => l.id));
  return out.filter((l) => !drop.has(l.id));
}
export interface Task {
  id: string;
  title: string;
  agent?: AgentId;
  due?: number;
  done: boolean;
  status: TaskStatus;
  notified?: boolean;
  started?: boolean;
  executionEnabled?: boolean;
  parentId?: string;
  dependsOn?: string[];
  objective?: string;
  deliverable?: string;
  constraints?: string[];
  acceptanceCriteria?: string[];
  progress?: string;
  result?: string;
  error?: string;
  attempts?: number;
  completedAt?: number;
  deliverableUrl?: string;
  at: number;
}
export type TaskStatus =
  | "queued"
  | "planning"
  | "executing"
  | "evaluating"
  | "blocked"
  | "failed"
  | "cancelled"
  | "completed";
export interface AgentStatus {
  status: "available" | "busy";
  detail: string;
  updated: number;
}
export interface Settings {
  ollamaUrl: string;
  model: string;
  agentModels: Partial<Record<AgentId, string>>;
  checkerModel: string; // model that checks task steps; empty uses the agent's model
  voice: boolean;
  autoSpeak: boolean;
  avatar: string;
  notionParentId: string;
  voiceEngine: "natural" | "system";
  ttsEngine: "kokoro" | "system" | "elevenlabs";
  passcode: string; // owner passcode for connected services (matches OWNER_PASSCODE secret)
  autoRead: boolean; // let agents run read-only lookups without asking
  autonomousResearch: boolean; // auto-run public research and publish requested Notion deliverables
  userName: string;
}
export interface McpServer {
  name: string;
  url: string;
  token?: string;
}
export interface Skill {
  id: string;
  name: string;
  description: string;
  triggers: string[];
  instructions: string;
  checklist: string[];
  constraints: string[];
  agents: AgentId[];
  enabled: boolean;
  at: number;
}
export interface State {
  mcpServers: McpServer[];
  notionAgentPages: Partial<Record<AgentId, string>>;
  agentStatus: Partial<Record<AgentId, AgentStatus>>;
  skills: Skill[];
  teamChat: TeamMessage[];
  teamChatSessions: TeamChatSession[];
  teamChatSessionId: string | null;
  teamChatSessionStartedAt: number | null;
  chats: Partial<Record<AgentId, Msg[]>>;
  approvals: Approval[];
  log: LogEntry[];
  threads: Thread[];
  metrics: Metric[];
  events: TraceEvent[];
  evalRuns: EvalRun[];
  docs: DocMeta[];
  notes: Note[];
  projects: Project[];
  lessons: Lesson[];
  tasks: Task[];
  profile: string;
  guardrails: string[];
  settings: Settings;
}

const KEY = "agentic-os:v1";
const initial: State = {
  mcpServers: [],
  notionAgentPages: {
    Kelly: "433178389c8a81d7a3b2f9fd1354bb9b",
    Stanley: "433178389c8a81759806c1016df977e8",
    Keisha: "433178389c8a81518fbfcb4a111fab4d",
    Cookie: "433178389c8a813181ffd90f85652cdb",
    Tyrone: "433178389c8a8149b4efe65ca84499f3",
  },
  agentStatus: {},
  teamChat: [],
  teamChatSessions: [],
  teamChatSessionId: null,
  teamChatSessionStartedAt: null,
  skills: [
    {
      id: "starter-substack-polisher",
      name: "Substack Long-Form Polisher",
      description: "Shape a long-form post while preserving the writer's voice.",
      triggers: ["substack", "essay", "long-form", "article"],
      instructions:
        "Build the argument clearly, preserve the author's voice, and strengthen transitions.",
      checklist: ["Identify the core argument", "Check the opening hook", "Remove repetition"],
      constraints: ["Do not invent personal experiences", "Ask before making factual claims"],
      agents: ["Tyrone"],
      enabled: true,
      at: 0,
    },
  ],
  chats: {},
  approvals: [],
  log: [],
  threads: [],
  metrics: [],
  events: [],
  evalRuns: [],
  docs: [],
  notes: [],
  projects: [],
  lessons: [],
  tasks: [],
  profile: "",
  guardrails: [
    "Never send a message, email or text without my explicit approval.",
    "Never make a purchase, payment or transaction without my approval.",
    "Never modify, delete or overwrite my code files. Review and suggest only.",
    "Never share my personal information with third parties.",
  ],
  settings: {
    ollamaUrl: "http://localhost:11434",
    model: "llama3.1:8b",
    agentModels: {},
    checkerModel: "",
    voice: true,
    autoSpeak: true,
    voiceEngine: "natural",
    ttsEngine: "kokoro",
    avatar: "",
    notionParentId: "",
    passcode: "",
    autoRead: true,
    autonomousResearch: true,
    userName: "Kiarrica",
  },
};

let state: State = initial;
let loaded = false;
const subs = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      const savedTeamChat = Array.isArray(saved.teamChat) ? saved.teamChat : initial.teamChat;
      state = {
        ...initial,
        ...saved,
        teamChat: savedTeamChat,
        teamChatSessions: Array.isArray(saved.teamChatSessions)
          ? saved.teamChatSessions
          : initial.teamChatSessions,
        teamChatSessionId:
          saved.teamChatSessionId ?? savedTeamChat[0]?.id ?? initial.teamChatSessionId,
        teamChatSessionStartedAt:
          saved.teamChatSessionStartedAt ??
          savedTeamChat[0]?.at ??
          initial.teamChatSessionStartedAt,
        tasks: Array.isArray(saved.tasks)
          ? saved.tasks.flatMap((task: unknown) => {
              const normalized = normalizeTask(task);
              return normalized ? [normalized] : [];
            })
          : initial.tasks,
        settings: {
          ...initial.settings,
          ...saved.settings,
          ttsEngine:
            saved.settings?.ttsEngine ??
            (saved.settings?.voiceEngine === "system" ? "system" : "kokoro"),
        },
      };
    }
  } catch {
    /* corrupted store: start fresh */
  }
}
export function getState() {
  load();
  return state;
}
export function setAgentStatus(agent: AgentId, status: "available" | "busy", detail: string) {
  setState((s) => ({
    ...s,
    agentStatus: {
      ...s.agentStatus,
      [agent]: { status, detail, updated: Date.now() },
    },
  }));
}
export function appendTeamChat(message: TeamMessage) {
  setState((s) => ({
    ...s,
    ...appendTeamMessage(
      {
        teamChat: s.teamChat ?? [],
        teamChatSessions: s.teamChatSessions ?? [],
        teamChatSessionId: s.teamChatSessionId ?? null,
        teamChatSessionStartedAt: s.teamChatSessionStartedAt ?? null,
      },
      message,
    ),
  }));
}
export function archiveIdleTeamChat(now = Date.now()) {
  setState((s) => {
    const archived = archiveIdleTeamChatState(
      {
        teamChat: s.teamChat ?? [],
        teamChatSessions: s.teamChatSessions ?? [],
        teamChatSessionId: s.teamChatSessionId ?? null,
        teamChatSessionStartedAt: s.teamChatSessionStartedAt ?? null,
      },
      now,
    );
    return archived ? { ...s, ...archived } : s;
  });
}
export function setState(fn: (s: State) => State) {
  load();
  state = fn(state);
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* quota */
  }
  subs.forEach((f) => f());
}
// Selectors may derive new arrays (filter/slice); cache per state snapshot so React sees stable values.
export function useStore<T>(sel: (s: State) => T): T {
  const cache = useRef<{ src: State | null; val: T } | null>(null);
  const read = (src: State) => {
    if (cache.current && cache.current.src === src) return cache.current.val;
    const val = sel(src);
    cache.current = { src, val };
    return val;
  };
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => read(getState()),
    () => read(initial),
  );
}
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export function exportAll() {
  const state = getState();
  const backup = {
    ...state,
    settings: { ...state.settings, passcode: "" },
    mcpServers: state.mcpServers.map(({ name, url }) => ({ name, url })),
  };
  return JSON.stringify(backup, null, 2);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const hasString = (value: Record<string, unknown>, key: string) => typeof value[key] === "string";
const hasNumber = (value: Record<string, unknown>, key: string) => typeof value[key] === "number";
const hasBoolean = (value: Record<string, unknown>, key: string) => typeof value[key] === "boolean";

function validateImportedArray(
  raw: unknown,
  key: string,
  valid: (value: Record<string, unknown>) => boolean,
) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) throw new Error(`Invalid backup field: ${key}`);
  if (!raw.every((item) => isRecord(item) && valid(item)))
    throw new Error(`Invalid backup item in: ${key}`);
  return raw;
}

function normalizeImport(raw: unknown): State {
  if (!isRecord(raw)) throw new Error("Backup must be a JSON object");

  const arrayKeys = [
    "mcpServers",
    "agentStatus",
    "skills",
    "teamChat",
    "teamChatSessions",
    "chats",
    "approvals",
    "log",
    "threads",
    "metrics",
    "events",
    "evalRuns",
    "docs",
    "notes",
    "projects",
    "lessons",
    "tasks",
    "guardrails",
  ] as const;
  for (const key of arrayKeys) {
    if (key === "chats") continue;
    if (raw[key] !== undefined && !Array.isArray(raw[key]))
      throw new Error(`Invalid backup field: ${key}`);
  }
  if (raw.chats !== undefined && !isRecord(raw.chats))
    throw new Error("Invalid backup field: chats");
  if (raw.agentStatus !== undefined && !isRecord(raw.agentStatus))
    throw new Error("Invalid backup field: agentStatus");
  if (raw.profile !== undefined && typeof raw.profile !== "string")
    throw new Error("Invalid backup field: profile");
  if (raw.notionAgentPages !== undefined && !isRecord(raw.notionAgentPages))
    throw new Error("Invalid backup field: notionAgentPages");

  const settings = isRecord(raw.settings) ? raw.settings : {};
  const importedSettings: Settings = { ...initial.settings };
  if (typeof settings.ollamaUrl === "string") importedSettings.ollamaUrl = settings.ollamaUrl;
  if (typeof settings.model === "string") importedSettings.model = settings.model;
  if (settings["agentModels"] !== undefined) {
    if (
      !isRecord(settings["agentModels"]) ||
      !Object.entries(settings["agentModels"]).every(
        ([agent, model]) =>
          ["Kelly", "Stanley", "Keisha", "Cookie", "Tyrone"].includes(agent) &&
          typeof model === "string",
      )
    )
      throw new Error("Invalid backup field: settings.agentModels");
    importedSettings.agentModels = settings["agentModels"] as Settings["agentModels"];
  }
  if (typeof settings["checkerModel"] === "string")
    importedSettings.checkerModel = settings["checkerModel"];
  if (typeof settings.voice === "boolean") importedSettings.voice = settings.voice;
  if (typeof settings.autoSpeak === "boolean") importedSettings.autoSpeak = settings.autoSpeak;
  if (settings.voiceEngine === "natural" || settings.voiceEngine === "system")
    importedSettings.voiceEngine = settings.voiceEngine;
  if (
    settings.ttsEngine === "kokoro" ||
    settings.ttsEngine === "system" ||
    settings.ttsEngine === "elevenlabs"
  )
    importedSettings.ttsEngine = settings.ttsEngine;
  if (typeof settings.autoRead === "boolean") importedSettings.autoRead = settings.autoRead;
  if (typeof settings.autonomousResearch === "boolean")
    importedSettings.autonomousResearch = settings.autonomousResearch;
  if (typeof settings.userName === "string") importedSettings.userName = settings.userName;
  if (typeof settings.avatar === "string")
    importedSettings.avatar = settings.avatar.slice(0, 500000);
  if (typeof settings.notionParentId === "string")
    importedSettings.notionParentId = settings.notionParentId;
  // Secrets are never restored from a portable backup.
  importedSettings.passcode = "";

  const mcpServers = Array.isArray(raw.mcpServers)
    ? raw.mcpServers
        .filter(isRecord)
        .map((server) => ({
          name: typeof server.name === "string" ? server.name : "",
          url: typeof server.url === "string" ? server.url : "",
        }))
        .filter((server) => server.name && server.url)
    : [];
  if (raw.mcpServers !== undefined && !Array.isArray(raw.mcpServers))
    throw new Error("Invalid backup field: mcpServers");
  if (
    raw.mcpServers &&
    Array.isArray(raw.mcpServers) &&
    !raw.mcpServers.every(
      (server) => isRecord(server) && hasString(server, "name") && hasString(server, "url"),
    )
  )
    throw new Error("Invalid backup item in: mcpServers");

  const skills =
    raw.skills === undefined
      ? [...initial.skills]
      : (validateImportedArray(
          raw.skills,
          "skills",
          (item) =>
            hasString(item, "id") &&
            hasString(item, "name") &&
            hasString(item, "description") &&
            Array.isArray(item.triggers) &&
            item.triggers.every((trigger) => typeof trigger === "string") &&
            hasString(item, "instructions") &&
            Array.isArray(item.checklist) &&
            item.checklist.every((step) => typeof step === "string") &&
            Array.isArray(item.constraints) &&
            item.constraints.every((rule) => typeof rule === "string") &&
            Array.isArray(item.agents) &&
            item.agents.every((agent) =>
              ["Kelly", "Stanley", "Keisha", "Cookie", "Tyrone"].includes(String(agent)),
            ) &&
            hasBoolean(item, "enabled") &&
            hasNumber(item, "at"),
        ) as Skill[]);

  if (isRecord(raw.chats)) {
    for (const [agent, messages] of Object.entries(raw.chats)) {
      if (!["Kelly", "Stanley", "Keisha", "Cookie", "Tyrone"].includes(agent))
        throw new Error("Invalid backup agent in: chats");
      if (
        !Array.isArray(messages) ||
        !messages.every(
          (message) =>
            isRecord(message) &&
            hasString(message, "id") &&
            (message.role === "user" || message.role === "assistant") &&
            hasString(message, "content") &&
            hasNumber(message, "at"),
        )
      )
        throw new Error("Invalid backup item in: chats");
    }
  }

  const approvals = validateImportedArray(
    raw.approvals,
    "approvals",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "agent") &&
      hasString(item, "type") &&
      hasString(item, "summary") &&
      isRecord(item.params) &&
      ["pending", "approved", "rejected", "done"].includes(String(item.status)) &&
      hasNumber(item, "at"),
  );
  const log = validateImportedArray(
    raw.log,
    "log",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "from") &&
      hasString(item, "to") &&
      hasString(item, "content") &&
      hasNumber(item, "at"),
  );
  const threads = validateImportedArray(
    raw.threads,
    "threads",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "title") &&
      hasString(item, "starter") &&
      Array.isArray(item.participants) &&
      item.participants.every((participant) => typeof participant === "string") &&
      Array.isArray(item.messages) &&
      item.messages.every(
        (message) =>
          isRecord(message) &&
          hasString(message, "id") &&
          hasString(message, "from") &&
          hasString(message, "content") &&
          hasNumber(message, "at"),
      ) &&
      (item.status === "active" || item.status === "done") &&
      (item.kind === undefined || item.kind === "social" || item.kind === "activity") &&
      (item.origin === undefined || item.origin === "team") &&
      hasNumber(item, "at"),
  );
  const metrics = validateImportedArray(
    raw.metrics,
    "metrics",
    (item) =>
      hasString(item, "id") &&
      ["chat", "staff", "tool", "approval", "eval"].includes(String(item.kind)) &&
      hasString(item, "label") &&
      hasBoolean(item, "ok") &&
      hasNumber(item, "ms") &&
      hasNumber(item, "at"),
  );
  const evalRuns = validateImportedArray(
    raw.evalRuns,
    "evalRuns",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "model") &&
      hasNumber(item, "at") &&
      Array.isArray(item.results),
  );
  const docs = validateImportedArray(
    raw.docs,
    "docs",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "name") &&
      ["pdf", "word", "text"].includes(String(item.kind)) &&
      hasNumber(item, "size") &&
      hasNumber(item, "chars") &&
      hasNumber(item, "parts") &&
      hasNumber(item, "at"),
  );
  const notes = validateImportedArray(
    raw.notes,
    "notes",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "agent") &&
      hasString(item, "title") &&
      hasString(item, "body") &&
      hasNumber(item, "at"),
  );
  const projects = validateImportedArray(
    raw.projects,
    "projects",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "name") &&
      hasString(item, "status") &&
      hasString(item, "summary") &&
      hasString(item, "stack") &&
      Array.isArray(item.next) &&
      item.next.every((step) => typeof step === "string") &&
      hasNumber(item, "updated"),
  );
  const lessons = validateImportedArray(
    raw.lessons,
    "lessons",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "agent") &&
      hasString(item, "text") &&
      hasNumber(item, "at"),
  );
  const tasks = validateImportedArray(
    raw.tasks,
    "tasks",
    (item) =>
      hasString(item, "id") &&
      hasString(item, "title") &&
      hasBoolean(item, "done") &&
      hasNumber(item, "at"),
  );
  const teamChat = validateImportedArray(
    raw.teamChat,
    "teamChat",
    (item) =>
      hasString(item, "id") &&
      (item.from === "you" ||
        ["Kelly", "Stanley", "Keisha", "Cookie", "Tyrone"].includes(String(item.from))) &&
      hasString(item, "content") &&
      hasNumber(item, "at"),
  );
  const teamChatSessions = validateImportedArray(
    raw.teamChatSessions,
    "teamChatSessions",
    (item) =>
      hasString(item, "id") &&
      hasNumber(item, "startedAt") &&
      hasNumber(item, "lastActivityAt") &&
      hasNumber(item, "closedAt") &&
      Array.isArray(item.messages) &&
      item.messages.every(
        (message) =>
          isRecord(message) &&
          hasString(message, "id") &&
          (message.from === "you" ||
            ["Kelly", "Stanley", "Keisha", "Cookie", "Tyrone"].includes(String(message.from))) &&
          hasString(message, "content") &&
          hasNumber(message, "at"),
      ),
  );
  if (
    raw.teamChatSessionId !== undefined &&
    raw.teamChatSessionId !== null &&
    typeof raw.teamChatSessionId !== "string"
  )
    throw new Error("Invalid backup field: teamChatSessionId");
  if (
    raw.teamChatSessionStartedAt !== undefined &&
    raw.teamChatSessionStartedAt !== null &&
    typeof raw.teamChatSessionStartedAt !== "number"
  )
    throw new Error("Invalid backup field: teamChatSessionStartedAt");

  return {
    ...initial,
    mcpServers,
    notionAgentPages: isRecord(raw.notionAgentPages)
      ? (raw.notionAgentPages as State["notionAgentPages"])
      : { ...initial.notionAgentPages },
    agentStatus: isRecord(raw.agentStatus) ? (raw.agentStatus as State["agentStatus"]) : {},
    skills: skills as Skill[],
    teamChat: teamChat as TeamMessage[],
    teamChatSessions: teamChatSessions as TeamChatSession[],
    teamChatSessionId:
      typeof raw.teamChatSessionId === "string"
        ? raw.teamChatSessionId
        : ((teamChat as TeamMessage[])[0]?.id ?? null),
    teamChatSessionStartedAt:
      typeof raw.teamChatSessionStartedAt === "number"
        ? raw.teamChatSessionStartedAt
        : ((teamChat as TeamMessage[])[0]?.at ?? null),
    chats: isRecord(raw.chats) ? (raw.chats as State["chats"]) : {},
    approvals: approvals as Approval[],
    log: log as LogEntry[],
    threads: threads as Thread[],
    metrics: metrics as Metric[],
    events: (Array.isArray(raw["events"]) ? raw["events"] : []).filter(
      (item): item is TraceEvent =>
        isRecord(item) &&
        hasString(item, "id") &&
        hasString(item, "kind") &&
        hasString(item, "message") &&
        hasNumber(item, "at"),
    ),
    evalRuns: evalRuns as EvalRun[],
    docs: docs as DocMeta[],
    notes: notes as Note[],
    projects: projects as Project[],
    lessons: lessons as Lesson[],
    tasks: (tasks as unknown[]).flatMap((task) => {
      const normalized = normalizeTask(task);
      return normalized ? [normalized] : [];
    }),
    profile: typeof raw.profile === "string" ? raw.profile : "",
    guardrails: Array.isArray(raw.guardrails)
      ? raw.guardrails.filter((rule): rule is string => typeof rule === "string")
      : [...initial.guardrails],
    settings: importedSettings,
  };
}

export function importAll(json: string) {
  const imported = normalizeImport(JSON.parse(json));
  setState(() => imported);
}

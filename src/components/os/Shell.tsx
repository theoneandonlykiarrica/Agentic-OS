import { Link, Outlet, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, type TouchEvent } from "react";
import { toast } from "sonner";
import {
  Bell,
  Blocks,
  BookOpen,
  CalendarDays,
  CheckSquare,
  FileText,
  FolderKanban,
  Gauge,
  Home,
  MessagesSquare,
  Settings,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { AGENTS } from "@/lib/os/agents";
import {
  archiveIdleTeamChat,
  getState,
  setState,
  TEAM_CHAT_IDLE_MS,
  useStore,
  type TeamMessage,
} from "@/lib/os/store";
import { promptBeforeReply } from "@/lib/os/team-chat";
import { playReminderChime, unlockReminderAudio } from "@/lib/os/reminder-audio";
import { Orb } from "./Orb";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { runReadyTasks } from "@/lib/os/task-manager";

const NAV = [
  { to: "/", label: "Home", icon: Home },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/approvals", label: "Approvals", icon: ShieldCheck },
  { to: "/tasks", label: "Tasks", icon: CheckSquare },
  { to: "/workspace", label: "Workspace", icon: BookOpen },
  { to: "/projects", label: "Projects", icon: FolderKanban },
  { to: "/documents", label: "Documents", icon: FileText },
  { to: "/mcp-architect", label: "MCP Architect", icon: Blocks },
  { to: "/skills", label: "Skills", icon: Sparkles },
  { to: "/log", label: "Staff chatter", icon: MessagesSquare },
  { to: "/performance", label: "Performance", icon: Gauge },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

function useReminders() {
  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      const due = getState().tasks.filter((t) => !t.done && !t.notified && t.due && t.due <= now);
      const scheduled = getState().tasks.filter(
        (t) => !t.done && !t.started && t.due && t.due <= now,
      );
      if (scheduled.length) {
        setState((s) => ({
          ...s,
          tasks: s.tasks.map((t) =>
            scheduled.some((x) => x.id === t.id)
              ? {
                  ...t,
                  started: true,
                  status: "queued",
                  executionEnabled: true,
                  acceptanceCriteria: t.acceptanceCriteria?.length
                    ? t.acceptanceCriteria
                    : [`Provide a verifiable result for: ${t.objective || t.title}`],
                }
              : t,
          ),
        }));
      }
      runReadyTasks(now);
      if (!due.length) return;
      due.forEach((t) => {
        toast(`Reminder: ${t.title}`, { icon: <Bell className="h-4 w-4" /> });
        if ("Notification" in window && Notification.permission === "granted")
          new Notification("Reminder", { body: t.title });
      });
      void playReminderChime().then((played) => {
        if (!played) toast.info("Tap the page once to enable reminder sounds.");
      });
      setState((s) => ({
        ...s,
        tasks: s.tasks.map((t) => (due.some((d) => d.id === t.id) ? { ...t, notified: true } : t)),
      }));
    };
    tick();
    const i = setInterval(tick, 20000);
    return () => clearInterval(i);
  }, []);
}

function useReminderAudioUnlock() {
  useEffect(() => {
    const unlock = () => unlockReminderAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
}

function useTeamChatToasts() {
  const messages = useStore((state) => state.teamChat ?? []);
  const navigate = useNavigate();
  const seen = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!seen.current) {
      seen.current = new Set(messages.map((message) => message.id));
      return;
    }

    messages.forEach((message, index) => {
      if (seen.current!.has(message.id)) return;
      seen.current!.add(message.id);
      if (message.from === "you") return;
      const agent = AGENTS.find((item) => item.id === message.from);
      if (!agent) return;

      const question = promptBeforeReply(messages, index);
      const privateContext = [
        "Continue this conversation privately.",
        question ? `My original team question was: ${question.slice(0, 1200)}` : "",
        `Your team reply was: ${message.content.slice(0, 1200)}`,
        "Help me explore this in more detail.",
      ]
        .filter(Boolean)
        .join("\n\n");

      toast.custom(
        (id) => (
          <TeamReplyToast
            agent={agent}
            message={message}
            onDismiss={() => toast.dismiss(id)}
            onDiscuss={() => {
              toast.dismiss(id);
              void navigate({
                to: "/agent/$agentId",
                params: { agentId: agent.id },
                search: { q: privateContext },
              });
            }}
          />
        ),
        { duration: 15_000 },
      );
    });
  }, [messages, navigate]);
}

function TeamReplyToast({
  agent,
  message,
  onDismiss,
  onDiscuss,
}: {
  agent: (typeof AGENTS)[number];
  message: TeamMessage;
  onDismiss: () => void;
  onDiscuss: () => void;
}) {
  const lastTap = useRef(0);
  const dismissOnDoubleTap = (event: TouchEvent<HTMLDivElement>) => {
    if (event.target instanceof HTMLElement && event.target.closest("button")) return;
    const now = Date.now();
    if (now - lastTap.current < 350) onDismiss();
    lastTap.current = now;
  };
  return (
    <div
      role="status"
      className="w-[min(24rem,calc(100vw-2rem))] rounded-2xl border border-border bg-background p-4 text-foreground shadow-xl"
      onDoubleClick={(event) => {
        if (!(event.target instanceof HTMLElement) || !event.target.closest("button")) onDismiss();
      }}
      onTouchEnd={dismissOnDoubleTap}
    >
      <div className="flex items-center gap-2">
        <Orb hue={agent.hue} size={22} agentDetail={agent.detail} />
        <strong className="flex-1 text-sm">{agent.name} replied in team chat</strong>
      </div>
      <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-sm text-muted-foreground">
        {message.content}
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          Dismiss
        </Button>
        <Button size="sm" onClick={onDiscuss}>
          Discuss privately
        </Button>
      </div>
      <p className="mt-2 text-right text-[11px] text-muted-foreground">
        Double-click or double-tap to dismiss
      </p>
    </div>
  );
}

function useTeamChatIdleArchive() {
  const messages = useStore((s) => s.teamChat ?? []);
  useEffect(() => {
    const last = messages.at(-1);
    if (!last) return;
    const delay = Math.max(last.at + TEAM_CHAT_IDLE_MS - Date.now(), 0);
    const timer = window.setTimeout(() => archiveIdleTeamChat(), delay);
    return () => window.clearTimeout(timer);
  }, [messages]);
}

export function Shell() {
  useReminders();
  useReminderAudioUnlock();
  useTeamChatToasts();
  useTeamChatIdleArchive();
  const pending = useStore((s) => s.approvals.filter((a) => a.status === "pending").length);
  const agentStatus = useStore((s) => s.agentStatus ?? {});
  return (
    <div className="mx-auto flex min-h-screen max-w-7xl gap-6 p-4 md:p-6">
      <aside className="glass sticky top-6 hidden h-[calc(100vh-3rem)] w-60 shrink-0 flex-col rounded-3xl p-4 md:flex">
        <Link to="/" className="mb-6 flex items-center gap-2 px-2">
          <Orb hue={320} size={28} />
          <span className="font-display text-lg font-semibold">Agentic OS</span>
        </Link>
        <nav className="space-y-1">
          {NAV.map(({ to, label, icon: Icon }) => (
            <Link
              key={to}
              to={to}
              activeOptions={{ exact: to === "/" }}
              className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-muted-foreground transition hover:bg-accent hover:text-accent-foreground [&.active]:bg-primary [&.active]:text-primary-foreground"
            >
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-primary/10 text-primary [&.active]:bg-primary-foreground/20">
                <Icon className="h-4 w-4" fill="currentColor" fillOpacity={0.12} />
              </span>
              {label}
              {to === "/approvals" && pending > 0 && (
                <span className="ml-auto rounded-full bg-destructive px-2 text-xs text-destructive-foreground">
                  {pending}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <div className="mt-6 px-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">
          Staff
        </div>
        <div className="mt-2 space-y-1">
          {AGENTS.map((a) => (
            <Link
              key={a.id}
              to="/agent/$agentId"
              params={{ agentId: a.id }}
              className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition hover:bg-accent [&.active]:bg-accent"
            >
              <Orb
                hue={a.hue}
                size={20}
                agentDetail={a.detail}
                state={agentStatus[a.id]?.status === "busy" ? "working" : "idle"}
              />
              <span className="flex-1">{a.name}</span>
              <span
                className={`h-2 w-2 rounded-full ${agentStatus[a.id]?.status === "busy" ? "bg-amber-400" : "bg-emerald-400"}`}
                title={agentStatus[a.id]?.status === "busy" ? "Busy" : "Available"}
              />
            </Link>
          ))}
        </div>
        <p className="mt-auto px-3 text-[11px] text-muted-foreground">
          Local-first · data stays in this browser
        </p>
      </aside>
      <main className="min-w-0 flex-1 pb-24 md:pb-0">
        <Outlet />
      </main>
      <nav className="glass fixed inset-x-3 bottom-3 z-40 flex justify-around rounded-2xl p-2 md:hidden">
        {NAV.map(({ to, icon: Icon, label }) => (
          <Link
            key={to}
            to={to}
            aria-label={label}
            activeOptions={{ exact: to === "/" }}
            className="rounded-xl p-2 text-muted-foreground [&.active]:bg-primary [&.active]:text-primary-foreground"
          >
            <Icon className="h-5 w-5" />
          </Link>
        ))}
      </nav>
      <Toaster />
    </div>
  );
}

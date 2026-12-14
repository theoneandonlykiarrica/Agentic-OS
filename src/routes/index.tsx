import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { AGENTS } from "@/lib/os/agents";
import { appendTeamChat, uid, useStore, type TeamMessage } from "@/lib/os/store";
import { Orb } from "@/components/os/Orb";
import { VoiceComposer } from "@/components/os/VoiceComposer";
import { routeIntents } from "@/lib/os/router-intent";
import { HandsFree } from "@/components/os/HandsFree";
import { ask, isAgentBusy } from "@/lib/os/runtime";
import { startThread } from "@/lib/os/collab";
import { isTeamStatusRequest, teamConversationMode } from "@/lib/os/collab-core";
import type { AgentId } from "@/lib/os/agents";
import { UserAvatar } from "@/components/os/UserAvatar";
import { Button } from "@/components/ui/button";
import { claimProactiveSlot, nextTeamProactiveAgent } from "@/lib/os/proactive";
import { useIdleProactive } from "@/hooks/useIdleProactive";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Home — Agentic OS" },
      {
        name: "description",
        content:
          "Talk to your personal AI staff: coding, learning, admin, writing and open-ended tasks.",
      },
      { property: "og:title", content: "Home — Agentic OS" },
      {
        property: "og:description",
        content:
          "Talk to your personal AI staff: coding, learning, admin, writing and open-ended tasks.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Home,
});

function Home() {
  const name = useStore((s) => s.settings.userName || "Kiarrica");
  const pending = useStore((s) => s.approvals.filter((a) => a.status === "pending").length);
  const tasks = useStore((s) => s.tasks.filter((t) => !t.done).slice(0, 5));
  const threads = useStore((s) => s.threads.slice(0, 4));
  const teamChat = useStore((s) => s.teamChat ?? []);
  const teamChatSessions = useStore((s) => s.teamChatSessions ?? []);
  const agentStatus = useStore((s) => s.agentStatus ?? {});
  const [busyIds, setBusyIds] = useState<AgentId[]>([]);
  const teamBusy =
    busyIds.length > 0 || AGENTS.some((agent) => agentStatus[agent.id]?.status === "busy");
  const initiateProactiveTeamChat = useCallback(async () => {
    const busy = AGENTS.filter(
      (agent) => isAgentBusy(agent.id) || agentStatus[agent.id]?.status === "busy",
    ).map((agent) => agent.id);
    const agentId = nextTeamProactiveAgent(teamChat.at(-1)?.from, busy);
    if (!agentId || !claimProactiveSlot("team")) return;
    const reply = await ask(
      agentId,
      "Start one genuinely useful, specific conversation with the user based on recent team context.",
      { from: "Team", proactive: true },
    );
    if (reply.content.trim())
      appendTeamChat({
        id: uid(),
        from: agentId,
        content: reply.content,
        at: Date.now(),
      });
  }, [agentStatus, teamChat]);
  useIdleProactive(!teamBusy, initiateProactiveTeamChat);

  const sendTeam = useCallback(async (text: string, allAgents = false) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const conversationMode = teamConversationMode(trimmed);
    const userMessage = { id: uid(), from: "you" as const, content: trimmed, at: Date.now() };
    appendTeamChat(userMessage);

    const statusRequest = isTeamStatusRequest(trimmed);
    const matched = (
      allAgents || conversationMode || statusRequest
        ? AGENTS.map((agent) => agent.id)
        : routeIntents(trimmed)
    ).filter((id) => !isAgentBusy(id));
    if (!matched.length) {
      appendTeamChat({
        id: uid(),
        from: "Cookie",
        content: "The relevant agents are still working. Give me a moment and try again.",
        at: Date.now(),
      });
      return;
    }

    const teamWork =
      !conversationMode &&
      matched.length > 1 &&
      (statusRequest ||
        trimmed.length > 600 ||
        /(\bhey\b|\bhi\b|\bmorning\b)\s+(team|everyone)|\beveryone\b|\ball agents\b|\bteam\b|who can help|project|delegat|yourselves|divide the work/i.test(
          trimmed,
        ));
    // Team chat is where you assign work and check in; the staff coordinate it in Staff chatter
    // and the coordinator reports the outcome back here.
    if (teamWork) {
      const lead = matched[0]!;
      const others = matched
        .slice(1)
        .map((id) => AGENTS.find((agent) => agent.id === id)?.name ?? id)
        .join(", ");
      appendTeamChat({
        id: uid(),
        from: lead,
        content: statusRequest
          ? `Checking in with ${others} in Staff chatter. I'll post everyone's status here.`
          : `Got it. I'm coordinating this with ${others} in Staff chatter and will post the results here when we're done.`,
        at: Date.now(),
        replyTo: userMessage.id,
      });
      startThread({
        title: trimmed.split("\n")[0]!.slice(0, 80),
        origin: "team",
        starter: "you",
        participants: matched,
        opening: trimmed,
      });
      return;
    }

    setBusyIds((ids) => [...new Set([...ids, ...matched])]);
    const replies = await Promise.all(
      matched.map(async (id) => {
        const reply = await ask(id, trimmed, { from: "Team" });
        appendTeamChat({
          id: uid(),
          from: id,
          content: reply.content,
          at: Date.now(),
          replyTo: userMessage.id,
        });
        return id;
      }),
    );
    setBusyIds((ids) => ids.filter((id) => !replies.includes(id)));

    if (matched.length > 1 && conversationMode !== null) {
      startThread({
        title: trimmed.split("\n")[0]!.slice(0, 80),
        ...(conversationMode ? { kind: conversationMode } : {}),
        starter: "you",
        participants: matched,
        opening: trimmed,
      });
    }
  }, []);
  const sendVoiceTeam = useCallback((text: string) => sendTeam(text, true), [sendTeam]);
  return (
    <div className="space-y-8">
      <header className="pt-4 text-center">
        <p className="text-sm text-muted-foreground">
          {name ? `Welcome back, ${name}` : "Welcome"}
        </p>
        <h1 className="mt-2 text-4xl font-semibold md:text-5xl">
          Your staff is <span className="text-primary">listening</span>.
        </h1>
      </header>
      <section className="grid grid-cols-2 justify-items-center gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-5">
        {AGENTS.map((a, i) => (
          <Link
            key={a.id}
            to="/agent/$agentId"
            params={{ agentId: a.id }}
            className="group flex w-full max-w-36 flex-col items-center rounded-[2rem] text-center"
          >
            <Orb
              hue={a.hue}
              size={92}
              float
              agentDetail={a.detail}
              expression={a.expression}
              accessoryColor={a.color}
              state={
                busyIds.includes(a.id) || agentStatus[a.id]?.status === "busy" ? "thinking" : "idle"
              }
              className="transition"
            />
            <span
              className="mt-3 font-display font-semibold"
              style={{ animationDelay: `${i * 0.4}s` }}
            >
              {a.name}
            </span>
            <span className="mt-1 min-h-8 text-xs leading-4 text-muted-foreground">
              {busyIds.includes(a.id) || agentStatus[a.id]?.status === "busy"
                ? agentStatus[a.id]?.detail || "Working on your request"
                : a.microcopy}
            </span>
            <span
              className="mt-2 rounded-full px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: `${a.color}22`, color: a.color }}
            >
              {busyIds.includes(a.id) || agentStatus[a.id]?.status === "busy"
                ? "Busy"
                : "Available"}
            </span>
          </Link>
        ))}
      </section>
      <HandsFree onSend={sendVoiceTeam} />
      <div className="mx-auto flex max-w-2xl flex-wrap justify-center gap-2">
        <Button
          variant="outline"
          disabled={busyIds.length > 0}
          onClick={() =>
            void sendTeam("Hey team, let's just hang out and chat for fun. What's new?")
          }
        >
          Chat with the team
        </Button>
        <Button
          variant="outline"
          disabled={busyIds.length > 0}
          onClick={() =>
            void sendTeam(
              "Let's have a team-versus-team challenge. Pick a fun activity and keep score.",
            )
          }
        >
          Start a team challenge
        </Button>
      </div>
      {teamChat.length > 0 && (
        <section className="glass mx-auto max-h-80 max-w-2xl space-y-3 overflow-y-auto rounded-3xl p-5">
          {teamChat.slice(-30).map((message) => (
            <TeamChatMessage key={message.id} message={message} />
          ))}
        </section>
      )}
      {teamChatSessions.length > 0 && (
        <section className="glass mx-auto max-w-2xl rounded-3xl p-5">
          <details>
            <summary className="cursor-pointer font-semibold">
              Past team chats ({teamChatSessions.length})
            </summary>
            <p className="mt-2 text-xs text-muted-foreground">
              Sessions close after five minutes without a message. Archived chats stay in this
              browser.
            </p>
            <div className="mt-3 max-h-[28rem] space-y-2 overflow-y-auto">
              {[...teamChatSessions].reverse().map((session) => {
                const firstUserMessage = session.messages.find((message) => message.from === "you");
                const title =
                  firstUserMessage?.content ?? session.messages[0]?.content ?? "Team conversation";
                return (
                  <details key={session.id} className="rounded-2xl bg-background/50 p-3">
                    <summary className="cursor-pointer">
                      <span className="text-xs text-muted-foreground">
                        {new Date(session.startedAt).toLocaleString()}
                      </span>
                      <span className="ml-2 text-sm">{title}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {session.messages.length} messages
                      </span>
                    </summary>
                    <div className="mt-3 space-y-3">
                      {session.messages.map((message) => (
                        <TeamChatMessage key={message.id} message={message} />
                      ))}
                    </div>
                  </details>
                );
              })}
            </div>
          </details>
        </section>
      )}
      <div className="mx-auto max-w-2xl">
        <VoiceComposer
          busy={busyIds.length > 0}
          showVoiceButton={false}
          placeholder="Say anything — I'll route it to the right agent…"
          onSend={(t) => void sendTeam(t)}
        />
      </div>
      <section className="grid gap-4 md:grid-cols-3">
        <Link to="/approvals" className="glass rounded-3xl p-5">
          <h3 className="font-semibold">Waiting for you</h3>
          <p className="mt-2 text-4xl font-display">{pending}</p>
          <p className="text-sm text-muted-foreground">actions need your approval</p>
        </Link>
        <Link to="/tasks" className="glass rounded-3xl p-5">
          <h3 className="font-semibold">Open tasks</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {tasks.length ? (
              tasks.map((t) => (
                <li key={t.id} className="truncate">
                  • {t.title}
                </li>
              ))
            ) : (
              <li className="text-muted-foreground">Nothing yet</li>
            )}
          </ul>
        </Link>
        <Link to="/log" className="glass rounded-3xl p-5">
          <h3 className="font-semibold">Staff chatter</h3>
          <ul className="mt-2 space-y-1 text-sm">
            {threads.length ? (
              threads.map((t) => {
                const m = t.messages[t.messages.length - 1];
                const n = m && m.from !== "you" ? AGENTS.find((a) => a.id === m.from)?.name : "You";
                return (
                  <li key={t.id} className="truncate">
                    <b>{n}</b>: {m?.content}
                  </li>
                );
              })
            ) : (
              <li className="text-muted-foreground">No conversations yet</li>
            )}
          </ul>
        </Link>
      </section>
    </div>
  );
}

function TeamChatMessage({ message }: { message: TeamMessage }) {
  const agent = message.from === "you" ? null : AGENTS.find((item) => item.id === message.from);
  const userName = useStore((state) => state.settings.userName || "Kiarrica");
  return (
    <div className="flex gap-3">
      {agent ? (
        <Orb
          hue={agent.hue}
          size={28}
          agentDetail={agent.detail}
          expression={agent.expression}
          accessoryColor={agent.color}
        />
      ) : (
        <UserAvatar size={28} />
      )}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-muted-foreground">{agent?.name ?? userName}</p>
        <p className="whitespace-pre-wrap text-sm">{message.content}</p>
      </div>
    </div>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2, Send, Trash2, Users } from "lucide-react";
import { AGENTS, type AgentId } from "@/lib/os/agents";
import { useStore, type Thread } from "@/lib/os/store";
import { deleteThread, joinThread, startThread } from "@/lib/os/collab";
import { Orb } from "@/components/os/Orb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { UserAvatar } from "@/components/os/UserAvatar";

const DESC =
  "Watch your agents talk with each other, start a staff huddle, or jump into their conversation.";
export const Route = createFileRoute("/log")({
  head: () => ({
    meta: [
      { title: "Staff chatter — Agentic OS" },
      { name: "description", content: DESC },
      { property: "og:title", content: "Staff chatter — Agentic OS" },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StaffChatter,
});

const agentOf = (id: string) => AGENTS.find((a) => a.id === id || a.name === id);

function StaffChatter() {
  const threads = useStore((s) => s.threads);
  const legacy = useStore((s) => s.log);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Staff chatter</h1>
        <p className="text-muted-foreground">
          Work huddles stay focused. From Home, you can also invite everyone into a relaxed chat or
          a turn-taking team challenge.
        </p>
      </div>
      <Huddle onStart={setOpen} />
      {threads.length === 0 && (
        <p className="glass rounded-2xl p-6 text-muted-foreground">
          No staff conversations yet. Start a huddle above, or ask an agent something that needs a
          teammate.
        </p>
      )}
      <ul className="space-y-3">
        {threads.map((t) => (
          <ThreadCard
            key={t.id}
            t={t}
            open={open === t.id}
            onToggle={() => setOpen(open === t.id ? null : t.id)}
          />
        ))}
      </ul>
      {legacy.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted-foreground">
            Earlier messages ({legacy.length})
          </summary>
          <ul className="mt-2 space-y-2">
            {legacy.map((l) => (
              <li key={l.id} className="glass rounded-2xl p-3">
                <b>{l.from}</b> → <b>{l.to}</b>: {l.content}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Huddle({ onStart }: { onStart: (id: string) => void }) {
  const [topic, setTopic] = useState("");
  const [who, setWho] = useState<AgentId[]>([]);
  const toggle = (id: AgentId) =>
    setWho((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));
  return (
    <section className="glass space-y-3 rounded-3xl p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Users className="h-5 w-5" /> Start a huddle
      </h2>
      <div className="flex flex-wrap gap-2">
        {AGENTS.map((a) => (
          <button
            key={a.id}
            onClick={() => toggle(a.id)}
            aria-pressed={who.includes(a.id)}
            className={`flex items-center gap-2 rounded-full border px-3 py-1 text-sm transition ${who.includes(a.id) ? "border-primary bg-primary/10" : "border-border opacity-70"}`}
          >
            <Orb hue={a.hue} size={18} agentDetail={a.detail} />
            {a.name}
          </button>
        ))}
      </div>
      <Textarea
        rows={2}
        value={topic}
        onChange={(e) => setTopic(e.target.value)}
        placeholder="Describe the assignment and the deliverable you want the team to produce."
      />
      <Button
        className="rounded-full"
        disabled={who.length < 2 || !topic.trim()}
        onClick={() => {
          onStart(
            startThread({
              title: topic.trim().split("\n")[0]!.slice(0, 80),
              starter: "you",
              participants: who,
              opening: topic.trim(),
            }),
          );
          setTopic("");
        }}
      >
        Start ({who.length} agents)
      </Button>
      {who.length < 2 && <p className="text-xs text-muted-foreground">Pick at least two agents.</p>}
    </section>
  );
}

function ThreadCard({ t, open, onToggle }: { t: Thread; open: boolean; onToggle: () => void }) {
  const [text, setText] = useState("");
  const last = t.messages[t.messages.length - 1];
  return (
    <li className="glass rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <button onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <div className="flex -space-x-1">
            {t.participants.map((p) => (
              <Orb key={p} hue={agentOf(p)?.hue ?? 0} size={22} agentDetail={agentOf(p)?.detail} />
            ))}
          </div>
          <span className="flex-1 truncate font-semibold">{t.title}</span>
          {t.kind && (
            <span className="rounded-full bg-primary/10 px-2 py-1 text-[11px] text-primary">
              {t.kind === "activity" ? "Team challenge" : "Social chat"}
            </span>
          )}
          {t.status === "active" ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Loader2 className="h-3 w-3 animate-spin" /> talking
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">{t.messages.length} messages</span>
          )}
        </button>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={`Delete staff conversation: ${t.title}`}
          title={`Delete ${t.title}`}
          className="shrink-0 text-muted-foreground hover:text-destructive"
          onClick={() => deleteThread(t.id)}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
      {!open && last && (
        <p className="mt-1 truncate text-sm text-muted-foreground">
          {last.from === "you" ? "You" : agentOf(last.from)?.name}: {last.content}
        </p>
      )}
      {open && (
        <div className="mt-3 space-y-3">
          {t.messages.map((m) => {
            const a = m.from === "you" ? null : agentOf(m.from);
            return (
              <div key={m.id} className="flex gap-2 text-sm">
                {a ? (
                  <Orb hue={a.hue} size={22} agentDetail={a.detail} />
                ) : (
                  <UserAvatar size={22} />
                )}
                <div className="flex-1">
                  <b>{a?.name ?? "You"}</b>
                  <span className="ml-2 text-xs text-muted-foreground">
                    {new Date(m.at).toLocaleTimeString()}
                  </span>
                  <p className="whitespace-pre-wrap">{m.content}</p>
                </div>
              </div>
            );
          })}
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              joinThread(t.id, text.trim());
              setText("");
            }}
          >
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Jump in…" />
            <Button type="submit" size="icon" aria-label="Send" disabled={t.status === "active"}>
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      )}
    </li>
  );
}

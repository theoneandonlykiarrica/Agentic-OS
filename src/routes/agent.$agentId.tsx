import { createFileRoute, notFound } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Markdown } from "@/components/os/Markdown";
import { FolderOpen, Volume2 } from "lucide-react";
import { getAgent, type AgentId } from "@/lib/os/agents";
import { getState, setState, useStore } from "@/lib/os/store";
import { toast } from "sonner";
import { docMessage } from "@/lib/os/docs-core";
import { ask, isAgentBusy, TOOL_PREFIX } from "@/lib/os/runtime";
import { claimProactiveSlot } from "@/lib/os/proactive";
import { useIdleProactive } from "@/hooks/useIdleProactive";
import { speak, stopSpeaking } from "@/lib/os/voice";
import { Orb } from "@/components/os/Orb";
import { VoiceComposer } from "@/components/os/VoiceComposer";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { CodeFolder } from "@/components/os/CodeFolder";
import { UserAvatar } from "@/components/os/UserAvatar";

export const Route = createFileRoute("/agent/$agentId")({
  validateSearch: (s: Record<string, unknown>): { q?: string; doc?: string } => ({
    ...(typeof s["q"] === "string" ? { q: s["q"] } : {}),
    ...(typeof s["doc"] === "string" ? { doc: s["doc"] } : {}),
  }),
  loader: ({ params }) => {
    const a = getAgent(params.agentId);
    if (!a) throw notFound();
    return { name: a.name, role: a.role };
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: `${loaderData?.name ?? "Agent"} — Agentic OS` },
      { name: "description", content: loaderData?.role ?? "Personal AI agent" },
      { property: "og:title", content: `${loaderData?.name ?? "Agent"} — Agentic OS` },
      { property: "og:description", content: loaderData?.role ?? "Personal AI agent" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AgentPage,
});

const EMPTY: never[] = [];

function AgentPage() {
  const { agentId } = Route.useParams();
  const { q, doc } = Route.useSearch();
  const nav = Route.useNavigate();
  const agent = getAgent(agentId)!;
  const agentStatus = useStore((s) => s.agentStatus ?? {});
  const chats = useStore((s) => s.chats);
  const msgs = chats[agentId as AgentId] ?? EMPTY;
  const notes = useStore((s) => s.notes);
  const autoSpeak = useStore((s) => s.settings.autoSpeak);
  const [stream, setStream] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const sentQ = useRef<string | null>(null);

  const send = async (t: string) => {
    setStream("");
    const reply = await ask(agent.id, t, { onToken: (tok) => setStream((p) => (p ?? "") + tok) });
    setStream(null);
    if (autoSpeak) void speak(reply.content, agent.voice, agent.id);
  };
  const initiateProactiveChat = useCallback(async () => {
    if (isAgentBusy(agent.id) || !claimProactiveSlot(`agent:${agent.id}`)) return;
    await ask(
      agent.id,
      "Review our recent conversation and saved context for one genuinely useful thing to bring up.",
      { proactive: true },
    );
  }, [agent.id]);
  useIdleProactive(
    stream === null && agentStatus[agent.id]?.status !== "busy",
    initiateProactiveChat,
  );
  const shareDoc = async (id: string, ask: string) => {
    const { readDocPart } = await import("@/lib/os/docs");
    const meta = getState().docs.find((d) => d.id === id);
    const r = await readDocPart(id, 1);
    if (!meta || !r) {
      toast.error("That document is no longer in your library.");
      return;
    }
    await send(docMessage(meta, r.text, ask));
  };
  const attach = async (files: File[], ask: string) => {
    const { addDoc } = await import("@/lib/os/docs");
    for (const f of files) {
      try {
        const m = await addDoc(f);
        await shareDoc(m.id, ask);
      } catch (e) {
        toast.error((e as Error).message);
      }
    }
  };
  useEffect(() => {
    if (q && sentQ.current !== q) {
      sentQ.current = q;
      void nav({ search: {}, replace: true });
      if (doc) void shareDoc(doc, q);
      else void send(q);
    }
  });
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs.length, stream]);
  useEffect(() => () => stopSpeaking(), [agentId]);
  const myNotes = notes.filter((n) => n.agent === agent.id);
  const lessons = useStore((s) => s.lessons ?? EMPTY);
  const myLessons = lessons.filter((l) => l.agent === agent.id);

  return (
    <div className="flex h-[calc(100vh-3rem)] flex-col">
      <header className="flex items-center gap-4 pb-4">
        <Orb
          hue={agent.hue}
          size={64}
          active={stream !== null}
          agentDetail={agent.detail}
          expression={agent.expression}
          accessoryColor={agent.color}
          state={stream !== null ? "thinking" : "idle"}
        />
        <div>
          <h1 className="text-2xl font-semibold">{agent.name}</h1>
          <p className="text-sm text-muted-foreground">{agent.role}</p>
          <p className="mt-1 text-xs font-semibold">
            {agentStatus[agent.id]?.status === "busy" ? (
              <span className="text-amber-600">● Busy · {agentStatus[agent.id]?.detail}</span>
            ) : (
              <span className="text-emerald-600">● Available</span>
            )}
          </p>
        </div>
      </header>
      <Tabs defaultValue="chat" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="w-fit rounded-full">
          <TabsTrigger value="chat" className="rounded-full">
            Talk
          </TabsTrigger>
          <TabsTrigger value="section" className="rounded-full">
            {agent.section} ({myNotes.length})
          </TabsTrigger>
          {agent.id === "Kelly" && (
            <TabsTrigger value="code" className="rounded-full">
              <FolderOpen className="h-3.5 w-3.5" />
              Code folder
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="chat" className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-4 pr-2">
            {msgs.length === 0 && stream === null && (
              <div className="flex flex-col items-center gap-4 py-10 text-center">
                <Orb
                  hue={agent.hue}
                  size={140}
                  float
                  agentDetail={agent.detail}
                  expression={agent.expression}
                  accessoryColor={agent.color}
                />
                <p className="max-w-sm text-muted-foreground">
                  {agent.tagline}. Tap Voice and just talk.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {agent.starters.map((s) => (
                    <Button
                      key={s}
                      variant="outline"
                      size="sm"
                      className="rounded-full"
                      onClick={() => void send(s)}
                    >
                      {s}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m) => (
              <Bubble
                key={m.id}
                role={m.role}
                content={m.content}
                hue={agent.hue}
                voice={agent.voice}
                agentId={agent.id}
                detail={agent.detail}
                expression={agent.expression}
                accessoryColor={agent.color}
                color={agent.color}
              />
            ))}
            {stream !== null && (
              <Bubble
                role="assistant"
                content={stream || "…thinking"}
                hue={agent.hue}
                voice={agent.voice}
                agentId={agent.id}
                detail={agent.detail}
                expression={agent.expression}
                accessoryColor={agent.color}
                color={agent.color}
              />
            )}
            <div ref={end} />
          </div>
          <VoiceComposer
            busy={stream !== null}
            onSend={(t) => void send(t)}
            onAttach={attach}
            placeholder={`Talk to ${agent.name}… (or attach a PDF, Word or text file)`}
          />
        </TabsContent>
        <TabsContent value="section" className="overflow-y-auto py-4">
          {myLessons.length > 0 && (
            <details className="glass mb-3 rounded-2xl p-4 text-sm">
              <summary className="cursor-pointer font-semibold">
                What {agent.name} has learned ({myLessons.length})
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {myLessons.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-2">
                    <span>{l.text}</span>
                    <button
                      className="text-xs text-muted-foreground hover:text-foreground"
                      onClick={() =>
                        setState((s) => ({ ...s, lessons: s.lessons.filter((x) => x.id !== l.id) }))
                      }
                    >
                      Kellyt
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {myNotes.length === 0 ? (
            <p className="text-muted-foreground">
              Nothing saved yet. Ask {agent.name} to save something.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {myNotes.map((n) => (
                <article key={n.id} className="glass rounded-2xl p-4">
                  <h3 className="font-semibold">{n.title}</h3>
                  <p className="text-xs text-muted-foreground">{new Date(n.at).toLocaleString()}</p>
                  <div className="prose prose-sm mt-2 max-w-none text-sm">
                    <Markdown>{n.body}</Markdown>
                  </div>
                </article>
              ))}
            </div>
          )}
        </TabsContent>
        {agent.id === "Kelly" && (
          <TabsContent value="code" className="overflow-y-auto py-4">
            <CodeFolder onReview={(t) => void send(t)} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function Bubble({
  role,
  content,
  hue,
  voice,
  agentId,
  detail,
  expression,
  accessoryColor,
  color,
}: {
  role: string;
  content: string;
  hue: number;
  voice: string;
  agentId: AgentId;
  detail: "glasses" | "leaf" | "star" | "spark" | "pen";
  expression: "smile" | "smirk" | "wink" | "grin" | "dimples";
  accessoryColor: string;
  color: string;
}) {
  if (role === "user" && content.startsWith(TOOL_PREFIX))
    return (
      <details className="mx-10 rounded-2xl border border-dashed px-3 py-2 text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          🔧 {content.split("\n")[0]!.slice(TOOL_PREFIX.length).trim()}
        </summary>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap">{content}</pre>
      </details>
    );
  const docM = role === "user" ? content.match(/\[document "(.+?)" id=\S+\]/) : null;
  if (docM) {
    const ask = content.slice(0, docM.index).trim();
    return (
      <div className="ml-auto flex max-w-[80%] items-end justify-end gap-2 text-right">
        <div className="space-y-1">
          {ask && (
            <p className="inline-block rounded-3xl bg-primary px-4 py-2 text-sm text-primary-foreground">
              {ask}
            </p>
          )}
          <p className="text-xs text-muted-foreground">📄 Shared “{docM[1]}”</p>
        </div>
        <UserAvatar size={28} />
      </div>
    );
  }
  if (role === "user")
    return (
      <div className="flex items-end justify-end gap-2">
        <div className="max-w-[80%] whitespace-pre-wrap rounded-3xl rounded-br-md bg-primary px-4 py-2 text-sm text-primary-foreground">
          {content}
        </div>
        <UserAvatar size={28} />
      </div>
    );
  return (
    <div className="flex gap-3">
      <Orb
        hue={hue}
        size={28}
        agentDetail={detail}
        expression={expression}
        accessoryColor={accessoryColor}
      />
      <div
        className="glass max-w-[85%] rounded-[1.75rem] rounded-tl-md px-4 py-3 text-sm"
        style={{ borderLeftWidth: 3, borderLeftColor: color }}
      >
        <div className="space-y-2 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_pre]:overflow-x-auto [&_pre]:rounded-xl [&_pre]:bg-muted [&_pre]:p-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5">
          <Markdown>{content}</Markdown>
        </div>
        <button
          aria-label="Read aloud"
          onClick={() => void speak(content, voice, agentId)}
          className="mt-1 text-muted-foreground hover:text-foreground"
        >
          <Volume2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

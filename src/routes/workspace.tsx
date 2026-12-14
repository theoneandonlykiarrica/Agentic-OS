import { createFileRoute, Link } from "@tanstack/react-router";
import { Markdown } from "@/components/os/Markdown";
import { AGENTS } from "@/lib/os/agents";
import { useStore } from "@/lib/os/store";
import { Orb } from "@/components/os/Orb";

export const Route = createFileRoute("/workspace")({
  head: () => ({
    meta: [
      { title: "Workspace — Agentic OS" },
      {
        name: "description",
        content:
          "Everything your agents produced, organized by section: Engineering, Schoolwork, Admin, Missions and Writing.",
      },
      { property: "og:title", content: "Workspace — Agentic OS" },
      {
        property: "og:description",
        content:
          "Everything your agents produced, organized by section: Engineering, Schoolwork, Admin, Missions and Writing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Workspace,
});

function Workspace() {
  const notes = useStore((s) => s.notes);
  const tasks = useStore((s) => s.tasks);
  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-semibold">Workspace</h1>
      {AGENTS.map((a) => {
        const list = notes.filter((n) => n.agent === a.id);
        const active = tasks.filter(
          (t) => t.agent === a.id && ["planning", "executing", "evaluating"].includes(t.status),
        );
        return (
          <section key={a.id}>
            <Link
              to="/agent/$agentId"
              params={{ agentId: a.id }}
              className="mb-3 flex items-center gap-2"
            >
              <Orb hue={a.hue} size={24} />
              <h2 className="text-xl font-semibold">{a.section}</h2>
              <span className="text-sm text-muted-foreground">· {a.name}</span>
            </Link>
            {active.length > 0 && (
              <div className="mb-3 rounded-xl border border-border/60 bg-muted/30 p-3 text-sm">
                <p className="font-medium">Active task</p>
                {active.map((t) => (
                  <p key={t.id} className="text-muted-foreground">
                    {t.title} — {t.progress ?? t.status}
                  </p>
                ))}
              </div>
            )}
            {list.length === 0 ? (
              <p className="text-sm text-muted-foreground">Empty for now.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-3">
                {list.map((n) => (
                  <article key={n.id} className="glass rounded-2xl p-4 text-sm">
                    <h3 className="font-semibold">{n.title}</h3>
                    <div className="mt-2 line-clamp-6">
                      <Markdown>{n.body}</Markdown>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

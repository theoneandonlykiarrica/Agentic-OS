import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { GitPullRequest, Network, Trash2 } from "lucide-react";
import { setState, useStore } from "@/lib/os/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Orb } from "@/components/os/Orb";

const DESC = "Every project Kelly keeps track of, plus plain-English pull request explanations.";
export const Route = createFileRoute("/projects")({
  head: () => ({
    meta: [
      { title: "Projects — Agentic OS" },
      { name: "description", content: DESC },
      { property: "og:title", content: "Projects — Agentic OS" },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Projects,
});

function Projects() {
  const projects = useStore((s) => s.projects);
  const [pr, setPr] = useState("");
  const nav = useNavigate();
  const askKelly = (q: string) =>
    void nav({ to: "/agent/$agentId", params: { agentId: "Kelly" }, search: { q } });

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-8">
      <header className="flex items-center gap-3">
        <Orb hue={210} size={44} />
        <div>
          <h1 className="font-display text-2xl font-semibold">Projects</h1>
          <p className="text-sm text-muted-foreground">{DESC}</p>
        </div>
      </header>

      <section className="glass space-y-3 rounded-3xl p-5">
        <h2 className="flex items-center gap-2 font-semibold">
          <GitPullRequest className="h-4 w-4" /> Understand a pull request
        </h2>
        <p className="text-sm text-muted-foreground">
          Paste a GitHub link. Kelly explains what it changes, draws the parts it touches, ranks the
          risky files worth your own eyes and lists what's missing. She never approves or merges.
        </p>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (pr.trim()) askKelly(`Explain this pull request so I can trust it: ${pr.trim()}`);
          }}
        >
          <Input
            value={pr}
            onChange={(e) => setPr(e.target.value)}
            placeholder="https://github.com/owner/repo/pull/42"
            aria-label="Pull request link"
          />
          <Button type="submit">Explain it</Button>
        </form>
      </section>

      <section className="space-y-3">
        {projects.length === 0 && (
          <p className="glass rounded-3xl p-5 text-sm text-muted-foreground">
            No projects yet. Tell Kelly about something you're building and she'll start tracking
            it.
          </p>
        )}
        {projects.map((p) => (
          <article key={p.id} className="glass space-y-2 rounded-3xl p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-lg font-semibold">{p.name}</h3>
              <span className="rounded-full bg-accent px-2 py-0.5 text-xs">{p.status}</span>
              <span className="ml-auto text-xs text-muted-foreground">
                Updated {new Date(p.updated).toLocaleDateString()}
              </span>
            </div>
            {p.summary && <p className="text-sm">{p.summary}</p>}
            {p.stack && <p className="text-xs text-muted-foreground">Stack: {p.stack}</p>}
            {p.next.length > 0 && (
              <ul className="list-disc pl-5 text-sm">
                {p.next.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => askKelly(`Draw the architecture diagram for ${p.name}.`)}
              >
                <Network className="h-4 w-4" /> Draw architecture
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  askKelly(`Let's catch up on ${p.name}. Where are we and what's next?`)
                }
              >
                Talk it through
              </Button>
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Remove ${p.name}`}
                onClick={() =>
                  setState((s) => ({ ...s, projects: s.projects.filter((x) => x.id !== p.id) }))
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

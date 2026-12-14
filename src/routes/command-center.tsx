import { createFileRoute } from "@tanstack/react-router";
import { useStore } from "@/lib/os/store";

export const Route = createFileRoute("/command-center")({
  component: CommandCenter,
});

function CommandCenter() {
  const tasks = useStore((s) => s.tasks);
  const projects = useStore((s) => s.projects);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Command Center</h1>
      <section className="space-y-3">
        <h2 className="font-medium">Tasks</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {tasks.map((t) => (
            <div key={t.id} className="glass rounded-2xl p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{t.title}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{t.status}</span>
              </div>
              {t.progress && <p className="mt-2 text-muted-foreground">{t.progress}</p>}
            </div>
          ))}
        </div>
      </section>
      <section className="space-y-3">
        <h2 className="font-medium">Projects</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {projects.map((p) => (
            <div key={p.id} className="glass rounded-2xl p-4 text-sm font-medium">
              {p.name}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

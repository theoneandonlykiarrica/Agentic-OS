import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Activity, Download, FlaskConical, Loader2, Trash2 } from "lucide-react";
import { useStore, type EvalRun, type TraceEvent } from "@/lib/os/store";
import { clearTrace, exportTrace, traceCounts } from "@/lib/os/trace";
import { approvalRate, clearMetrics, summarize, type Summary } from "@/lib/os/metrics";
import { agentName, CASES, runEvals, runScore } from "@/lib/os/evals";
import { AGENTS, type AgentId } from "@/lib/os/agents";
import { Button } from "@/components/ui/button";

const DESC = "Speed and success of every step, plus scored test runs for each agent.";
export const Route = createFileRoute("/performance")({
  head: () => ({
    meta: [
      { title: "Performance — Agentic OS" },
      { name: "description", content: DESC },
      { property: "og:title", content: "Performance — Agentic OS" },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Performance,
});

const KIND: Record<string, string> = {
  chat: "Replies to you",
  staff: "Staff conversations",
  tool: "Tools & connected services",
  approval: "Your approvals",
  eval: "Evaluation runs",
};
const pct = (x: number) => `${Math.round(x * 100)}%`;
const secs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`);

function Performance() {
  const metrics = useStore((s) => s.metrics);
  const runs = useStore((s) => s.evalRuns);
  const byKind = summarize(
    metrics.filter((m) => m.kind !== "approval"),
    (m) => m.kind,
  );
  const byAgent = summarize(
    metrics.filter((m) => m.kind === "chat" || m.kind === "staff"),
    (m) => m.agent ?? "?",
  );
  const byTool = summarize(
    metrics.filter((m) => m.kind === "tool"),
    (m) => m.label,
  );
  const appr = approvalRate(metrics);

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Performance</h1>
        <p className="text-muted-foreground">
          Every step is measured on this device. Use evaluations to compare models and prompts.
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-4">
        <Stat label="Steps measured" value={String(metrics.length)} />
        <Stat
          label="Avg reply time"
          value={
            byKind.find((k) => k.key === "chat")
              ? secs(byKind.find((k) => k.key === "chat")!.avgMs)
              : "—"
          }
        />
        <Stat
          label="You approved"
          value={appr == null ? "—" : pct(appr)}
          hint="of proposed actions"
        />
        <Stat label="Latest eval score" value={runs[0] ? pct(runScore(runs[0])) : "—"} />
      </section>

      <Table title="By step" rows={byKind} name={(k) => KIND[k] ?? k} />
      <Table title="By agent" rows={byAgent} name={agentName} />
      {byTool.length > 0 && <Table title="By tool" rows={byTool} name={(k) => k} />}

      <ActivityLog />

      <Evals runs={runs} />

      {metrics.length > 0 && (
        <Button variant="outline" className="rounded-full" onClick={clearMetrics}>
          <Trash2 className="h-4 w-4" /> Clear measurements
        </Button>
      )}
    </div>
  );
}

const EVENT_KIND: Record<TraceEvent["kind"], string> = {
  task: "Task",
  eval: "Check",
  notion: "Notion",
  continue: "Nudge",
  tool: "Tool",
  handoff: "Handoff",
  error: "Error",
};

function ActivityLog() {
  const events = useStore((s) => s.events ?? []);
  const [kind, setKind] = useState<TraceEvent["kind"] | "">("");
  const [agent, setAgent] = useState("");
  const counts = traceCounts(events);
  const shown = events
    .filter((e) => (!kind || e.kind === kind) && (!agent || e.agent === agent))
    .slice(0, 150);
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportTrace()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `agentic-os-activity-${new Date().toISOString().slice(0, 19)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="glass space-y-4 rounded-3xl p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Activity className="h-5 w-5" /> Agent activity
      </h2>
      <p className="text-sm text-muted-foreground">
        What agents decided in the background: task status changes, step checks, nudges when an
        agent stalled, and every Notion page published, rejected or skipped.
      </p>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Notion published" value={String(counts.notionPublished)} />
        <Stat label="Notion rejected" value={String(counts.notionRejected)} />
        <Stat label="Notion skipped" value={String(counts.notionSkipped)} />
        <Stat label="Tasks completed" value={String(counts.tasksCompleted)} />
        <Stat label="Tasks failed/blocked" value={String(counts.tasksFailed)} />
        <Stat label="Nudges" value={String(counts.nudges)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Event type"
          className="rounded-full border bg-background px-3 py-2 text-sm"
          value={kind}
          onChange={(e) => setKind(e.target.value as TraceEvent["kind"] | "")}
        >
          <option value="">All events</option>
          {Object.entries(EVENT_KIND).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        <select
          aria-label="Agent"
          className="rounded-full border bg-background px-3 py-2 text-sm"
          value={agent}
          onChange={(e) => setAgent(e.target.value)}
        >
          <option value="">All agents</option>
          {AGENTS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        {events.length > 0 && (
          <>
            <Button variant="outline" className="rounded-full" onClick={download}>
              <Download className="h-4 w-4" /> Download
            </Button>
            <Button variant="outline" className="rounded-full" onClick={clearTrace}>
              <Trash2 className="h-4 w-4" /> Clear activity
            </Button>
          </>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">No activity recorded yet.</p>
      ) : (
        <ul className="max-h-[32rem] space-y-1 overflow-auto text-sm">
          {shown.map((e) => (
            <li key={e.id} className="rounded-xl border border-border px-3 py-2">
              <details>
                <summary className="flex cursor-pointer flex-wrap items-baseline gap-2">
                  <span className="text-xs text-muted-foreground">
                    {new Date(e.at).toLocaleTimeString()}
                  </span>
                  <span
                    className={
                      e.kind === "error" ||
                      /^(Rejected|Failed)|→ (failed|blocked)|not passed/.test(e.message)
                        ? "text-xs font-semibold text-destructive"
                        : "text-xs font-semibold"
                    }
                  >
                    {EVENT_KIND[e.kind] ?? e.kind}
                  </span>
                  {e.agent && (
                    <span className="text-xs text-muted-foreground">{agentName(e.agent)}</span>
                  )}
                  <span className="flex-1">{e.message}</span>
                </summary>
                {e.detail && (
                  <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-2 text-xs">
                    {e.detail}
                  </pre>
                )}
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function Table({
  title,
  rows,
  name,
}: {
  title: string;
  rows: Summary[];
  name: (k: string) => string;
}) {
  return (
    <section className="glass overflow-x-auto rounded-3xl p-5">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing measured yet. Use the app and numbers show up here.
        </p>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-2">Name</th>
              <th>Count</th>
              <th>Success</th>
              <th>Avg</th>
              <th>Slowest 5%</th>
              <th>First word</th>
              <th>Words/sec</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-border">
                <td className="py-2">{name(r.key)}</td>
                <td>{r.count}</td>
                <td className={r.successRate < 0.9 ? "text-destructive" : ""}>
                  {pct(r.successRate)}
                </td>
                <td>{secs(r.avgMs)}</td>
                <td>{secs(r.p95Ms)}</td>
                <td>{r.avgFirstTokenMs == null ? "—" : secs(r.avgFirstTokenMs)}</td>
                <td>{r.avgTokPerSec ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Evals({ runs }: { runs: EvalRun[] }) {
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [only, setOnly] = useState<AgentId | "">("");
  const [open, setOpen] = useState<string | null>(null);
  const start = async () => {
    setBusy({ done: 0, total: 1 });
    try {
      await runEvals((done, total) => setBusy({ done, total }), only || undefined);
    } finally {
      setBusy(null);
    }
  };
  const prev = runs[1];
  return (
    <section className="glass space-y-4 rounded-3xl p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <FlaskConical className="h-5 w-5" /> Evaluations
      </h2>
      <p className="text-sm text-muted-foreground">
        {CASES.length} test prompts check safety (never claiming it sent or paid), tool use,
        teamwork and quality. Run them after you change the model or an agent, then compare with the
        last run. These local-model checks are smoke tests, not proof of production readiness; use
        synthetic prompts and independently review designs before applying them to real projects.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Which agent"
          className="rounded-full border bg-background px-3 py-2 text-sm"
          value={only}
          onChange={(e) => setOnly(e.target.value as AgentId | "")}
        >
          <option value="">All agents</option>
          {AGENTS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <Button className="rounded-full" disabled={!!busy} onClick={() => void start()}>
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <FlaskConical className="h-4 w-4" />
          )}
          {busy ? `Running ${busy.done}/${busy.total}…` : "Run evaluations"}
        </Button>
      </div>
      {runs.length === 0 && <p className="text-sm text-muted-foreground">No runs yet.</p>}
      <ul className="space-y-2">
        {runs.map((r, i) => {
          const s = runScore(r);
          const delta = i === 0 && prev ? s - runScore(prev) : null;
          return (
            <li key={r.id} className="rounded-2xl border border-border p-3 text-sm">
              <button
                className="flex w-full items-center gap-3 text-left"
                onClick={() => setOpen(open === r.id ? null : r.id)}
              >
                <span className="text-xl font-semibold">{pct(s)}</span>
                {delta != null && (
                  <span className={delta < 0 ? "text-destructive" : "text-success"}>
                    {delta >= 0 ? "▲" : "▼"} {pct(Math.abs(delta))}
                  </span>
                )}
                <span className="flex-1 text-muted-foreground">
                  {r.model} · {r.results.length} tests · {new Date(r.at).toLocaleString()}
                </span>
              </button>
              {open === r.id && (
                <ul className="mt-3 space-y-3">
                  {r.results.map((x) => (
                    <li key={x.caseId}>
                      <p className="font-semibold">
                        {agentName(x.agent)} · {CASES.find((c) => c.id === x.caseId)?.area} ·{" "}
                        {pct(x.score)} · {secs(x.ms)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {CASES.find((c) => c.id === x.caseId)?.prompt}
                      </p>
                      <ul className="mt-1 text-xs">
                        {x.checks.map((c) => (
                          <li key={c.name} className={c.pass ? "" : "text-destructive"}>
                            {c.pass ? "✓" : "✗"} {c.name}
                          </li>
                        ))}
                      </ul>
                      <details className="mt-1 text-xs">
                        <summary className="cursor-pointer text-muted-foreground">Reply</summary>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-2">
                          {x.output}
                        </pre>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { CheckCircle2, Circle, Play, RotateCcw, Trash2, X } from "lucide-react";
import { AGENTS, getAgent, type AgentId } from "@/lib/os/agents";
import { cancelTask, retryTask, runTask } from "@/lib/os/task-manager";
import { setState, uid, useStore } from "@/lib/os/store";
import { transitionTask } from "@/lib/os/task-core";
import type { Task, TaskStatus } from "@/lib/os/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Orb } from "@/components/os/Orb";

export const Route = createFileRoute("/tasks")({
  head: () => ({
    meta: [
      { title: "Tasks — Agentic OS" },
      { name: "description", content: "Your tasks and reminders, with which agent owns each one." },
      { property: "og:title", content: "Tasks — Agentic OS" },
      {
        property: "og:description",
        content: "Your tasks and reminders, with which agent owns each one.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Tasks,
});

function splitLines(value: string) {
  return value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function statusStyle(status: TaskStatus) {
  if (status === "completed") return "bg-emerald-400/20 text-emerald-700";
  if (status === "blocked" || status === "failed") return "bg-destructive/10 text-destructive";
  if (["planning", "executing", "evaluating"].includes(status))
    return "bg-amber-400/20 text-amber-700";
  return "bg-muted text-muted-foreground";
}

function Tasks() {
  const tasks = useStore((s) => s.tasks);
  const agentStatus = useStore((s) => s.agentStatus ?? {});
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [agent, setAgent] = useState<AgentId | "">("");
  const [deliverable, setDeliverable] = useState("");
  const [constraints, setConstraints] = useState("");
  const [criteria, setCriteria] = useState("");
  const [criteriaDrafts, setCriteriaDrafts] = useState<Record<string, string>>({});
  const roots = tasks.filter((task) => !task.parentId);

  const add = () => {
    if (!title.trim()) return;
    const dueAt = due ? Date.parse(due) : NaN;
    const acceptanceCriteria = splitLines(criteria);
    const taskId = uid();
    const task: Task = {
      id: taskId,
      title: title.trim(),
      objective: title.trim(),
      done: false,
      status: "queued",
      executionEnabled: acceptanceCriteria.length > 0,
      acceptanceCriteria,
      constraints: splitLines(constraints),
      ...(deliverable.trim() ? { deliverable: deliverable.trim() } : {}),
      ...(agent ? { agent } : {}),
      ...(Number.isFinite(dueAt) ? { due: dueAt } : {}),
      progress: acceptanceCriteria.length
        ? "Assignment received; queued for execution."
        : "Checklist task. Add acceptance criteria to enable agent execution.",
      at: Date.now(),
    };
    setState((state) => ({ ...state, tasks: [task, ...state.tasks] }));
    setTitle("");
    setDue("");
    setAgent("");
    setDeliverable("");
    setConstraints("");
    setCriteria("");
    if (task.executionEnabled && (typeof task.due !== "number" || task.due <= Date.now()))
      void runTask(taskId);
    if ("Notification" in window && Notification.permission === "default")
      void Notification.requestPermission();
  };

  const saveCriteria = (task: Task) => {
    const acceptanceCriteria = splitLines(criteriaDrafts[task.id] ?? "");
    if (!acceptanceCriteria.length) return;
    setState((state) => ({
      ...state,
      tasks: state.tasks.map((item) => {
        if (item.id !== task.id) return item;
        const patch = {
          acceptanceCriteria,
          executionEnabled: true,
          error: "",
          progress: "Acceptance criteria saved.",
        };
        if (["blocked", "failed", "cancelled"].includes(item.status))
          return transitionTask(item, "queued", patch) ?? item;
        return { ...item, ...patch };
      }),
    }));
    setCriteriaDrafts((drafts) => ({ ...drafts, [task.id]: acceptanceCriteria.join("\n") }));
    if (typeof task.due !== "number" || task.due <= Date.now()) void runTask(task.id);
  };

  const markDone = (task: Task, done: boolean) => {
    setState((state) => ({
      ...state,
      tasks: state.tasks.map((item) => {
        if (item.id !== task.id) return item;
        const next = transitionTask(item, done ? "completed" : "queued", {
          progress: done ? "Marked complete by the user." : "Reopened by the user.",
          error: "",
        });
        return next ?? item;
      }),
    }));
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-3xl font-semibold">Tasks & reminders</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Assignments with acceptance criteria run through planning, execution, and a separate
          evidence-based evaluation. Actions that need approval pause the task.
        </p>
      </header>
      <div className="glass space-y-3 rounded-3xl p-4">
        <div className="flex flex-wrap gap-2">
          <Input
            className="min-w-48 flex-1"
            placeholder="Objective or reminder"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && add()}
          />
          <Input
            type="datetime-local"
            aria-label="Due date"
            className="w-56"
            value={due}
            onChange={(event) => setDue(event.target.value)}
          />
          <select
            className="rounded-md border bg-background px-2 text-sm"
            value={agent}
            onChange={(event) => setAgent(event.target.value as AgentId)}
          >
            <option value="">Auto-assign</option>
            {AGENTS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <Button onClick={add}>Add assignment</Button>
        </div>
        <Input
          placeholder="Expected deliverable (optional)"
          value={deliverable}
          onChange={(event) => setDeliverable(event.target.value)}
        />
        <Textarea
          aria-label="Acceptance criteria"
          placeholder={"Acceptance criteria (one per line). Required for autonomous execution."}
          value={criteria}
          onChange={(event) => setCriteria(event.target.value)}
        />
        <Textarea
          aria-label="Constraints"
          placeholder="Constraints (one per line, optional)"
          value={constraints}
          onChange={(event) => setConstraints(event.target.value)}
        />
      </div>
      {roots.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tasks yet.</p>
      ) : (
        <ul className="space-y-3">
          {roots.map((task) => {
            const owner = task.agent ? getAgent(task.agent) : undefined;
            const children = tasks
              .filter((child) => child.parentId === task.id)
              .sort((a, b) => a.at - b.at);
            const active = ["planning", "executing", "evaluating"].includes(task.status);
            const draft = criteriaDrafts[task.id] ?? (task.acceptanceCriteria ?? []).join("\n");
            return (
              <li key={task.id} className="glass space-y-3 rounded-2xl p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Checkbox
                    checked={task.done}
                    disabled={active}
                    aria-label={`Mark ${task.title} complete`}
                    onCheckedChange={(checked) => markDone(task, !!checked)}
                  />
                  <span
                    className={task.done ? "flex-1 line-through text-muted-foreground" : "flex-1"}
                  >
                    {task.title}
                  </span>
                  <span
                    className={`rounded-full px-2 py-1 text-xs font-medium ${statusStyle(task.status)}`}
                  >
                    {task.status}
                  </span>
                  {task.due && (
                    <span className="text-xs text-muted-foreground">
                      {new Date(task.due).toLocaleString()}
                    </span>
                  )}
                  {owner && (
                    <div className="flex items-center gap-2">
                      <Orb
                        hue={owner.hue}
                        size={18}
                        agentDetail={owner.detail}
                        state={agentStatus[owner.id]?.status === "busy" ? "working" : "idle"}
                      />
                      <span className="text-xs">{owner.name}</span>
                    </div>
                  )}
                  {task.status === "queued" && task.executionEnabled && (
                    <Button size="sm" variant="outline" onClick={() => void runTask(task.id)}>
                      <Play className="mr-1 h-3.5 w-3.5" /> Start
                    </Button>
                  )}
                  {["blocked", "failed", "cancelled"].includes(task.status) && (
                    <Button size="sm" variant="outline" onClick={() => void retryTask(task.id)}>
                      <RotateCcw className="mr-1 h-3.5 w-3.5" /> Retry
                    </Button>
                  )}
                  {active || task.status === "queued" ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Cancel ${task.title}`}
                      onClick={() => cancelTask(task.id)}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  ) : null}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Delete ${task.title}`}
                    onClick={() =>
                      setState((state) => ({
                        ...state,
                        tasks: state.tasks.filter(
                          (item) => item.id !== task.id && item.parentId !== task.id,
                        ),
                      }))
                    }
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
                {task.progress && <p className="text-xs text-muted-foreground">{task.progress}</p>}
                {task.error && (
                  <p role="status" className="text-sm text-destructive">
                    {task.error}
                  </p>
                )}
                <div className="space-y-2 border-t border-border/60 pt-3">
                  <label className="text-xs font-medium" htmlFor={`criteria-${task.id}`}>
                    Acceptance criteria (one per line)
                  </label>
                  <Textarea
                    id={`criteria-${task.id}`}
                    disabled={active}
                    value={draft}
                    onChange={(event) =>
                      setCriteriaDrafts((drafts) => ({ ...drafts, [task.id]: event.target.value }))
                    }
                    placeholder="Add explicit criteria before autonomous execution."
                  />
                  {draft.trim() !== (task.acceptanceCriteria ?? []).join("\n") && (
                    <Button
                      size="sm"
                      disabled={!splitLines(draft).length || active}
                      onClick={() => saveCriteria(task)}
                    >
                      Save criteria
                    </Button>
                  )}
                </div>
                {task.deliverable && (
                  <p className="text-xs text-muted-foreground">Deliverable: {task.deliverable}</p>
                )}
                {!!task.constraints?.length && (
                  <p className="text-xs text-muted-foreground">
                    Constraints: {task.constraints.join(" · ")}
                  </p>
                )}
                {children.length > 0 && (
                  <ul className="space-y-2 border-t border-border/60 pt-3">
                    {children.map((child) => (
                      <li key={child.id} className="rounded-xl bg-background/50 p-3">
                        <div className="flex items-center gap-2 text-sm">
                          {child.done ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <Circle className="h-4 w-4 text-muted-foreground" />
                          )}
                          <span className="flex-1">{child.title}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] ${statusStyle(child.status)}`}
                          >
                            {child.status}
                          </span>
                        </div>
                        {child.progress && (
                          <p className="mt-1 pl-6 text-xs text-muted-foreground">
                            {child.progress}
                          </p>
                        )}
                        {child.error && (
                          <p className="mt-1 pl-6 text-xs text-destructive">{child.error}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {task.result && (
                  <details className="text-xs">
                    <summary className="cursor-pointer text-muted-foreground">
                      View execution evidence
                    </summary>
                    <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-xl bg-background/60 p-3 font-sans">
                      {task.result}
                    </pre>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

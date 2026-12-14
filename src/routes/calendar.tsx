import { createFileRoute } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { CalendarDays, Trash2 } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { AGENTS, type AgentId } from "@/lib/os/agents";
import { taskDates, tasksOnDate, toDateTimeInput } from "@/lib/os/calendar-core";
import { transitionTask } from "@/lib/os/task-core";
import { setState, uid, useStore } from "@/lib/os/store";

export const Route = createFileRoute("/calendar")({
  head: () => ({
    meta: [
      { title: "Calendar — Agentic OS" },
      { name: "description", content: "A local calendar for deadlines and agent reminders." },
    ],
  }),
  component: CalendarPage,
});

function CalendarPage() {
  const tasks = useStore((state) => state.tasks);
  const [selectedDate, setSelectedDate] = useState(() => new Date());
  const [due, setDue] = useState(() => toDateTimeInput(new Date()));
  const [title, setTitle] = useState("");
  const [agent, setAgent] = useState<AgentId | "">("");
  const [error, setError] = useState("");
  const entries = tasksOnDate(tasks, selectedDate);

  const addEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const dueAt = new Date(due).getTime();
    if (!title.trim() || !Number.isFinite(dueAt)) {
      setError("Enter a title and a valid date and time.");
      return;
    }
    setState((state) => ({
      ...state,
      tasks: [
        {
          id: uid(),
          title: title.trim(),
          done: false,
          status: "queued",
          executionEnabled: false,
          at: Date.now(),
          due: dueAt,
          ...(agent ? { agent } : {}),
        },
        ...state.tasks,
      ],
    }));
    setTitle("");
    setError("");
    if ("Notification" in window && Notification.permission === "default")
      void Notification.requestPermission();
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="flex items-center gap-2 text-3xl font-semibold">
          <CalendarDays className="h-7 w-7" /> Calendar
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Deadlines and reminders stay in this browser. Agent-proposed dates need your approval.
        </p>
      </header>
      <div className="grid gap-5 lg:grid-cols-[minmax(20rem,1fr)_minmax(19rem,0.8fr)]">
        <section className="glass flex justify-center rounded-3xl p-3 sm:p-5">
          <Calendar
            mode="single"
            selected={selectedDate}
            onSelect={(date) => {
              if (!date) return;
              setSelectedDate(date);
              setDue(toDateTimeInput(date));
            }}
            modifiers={{ hasDeadline: taskDates(tasks) }}
            modifiersClassNames={{ hasDeadline: "bg-primary/10 font-semibold" }}
            className="w-full max-w-lg"
          />
        </section>
        <section className="glass space-y-4 rounded-3xl p-5">
          <div>
            <h2 className="text-xl font-semibold">
              {selectedDate.toLocaleDateString(undefined, {
                weekday: "long",
                month: "long",
                day: "numeric",
                year: "numeric",
              })}
            </h2>
            <p className="text-sm text-muted-foreground">
              {entries.length
                ? `${entries.length} scheduled item${entries.length === 1 ? "" : "s"}`
                : "Nothing scheduled"}
            </p>
          </div>
          <form className="space-y-2 border-b border-border pb-4" onSubmit={addEntry}>
            <Input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Add a deadline or reminder"
              aria-label="Calendar item title"
            />
            <Input
              type="datetime-local"
              value={due}
              onChange={(event) => setDue(event.target.value)}
              aria-label="Date and time"
              required
            />
            <div className="flex gap-2">
              <select
                className="min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
                value={agent}
                onChange={(event) => setAgent(event.target.value as AgentId | "")}
                aria-label="Assign to agent"
              >
                <option value="">No agent</option>
                {AGENTS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <Button type="submit">Add to calendar</Button>
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
          </form>
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">Choose a date or add something above.</p>
          ) : (
            <ul className="space-y-2">
              {entries.map((entry) => {
                const owner = AGENTS.find((item) => item.id === entry.agent);
                return (
                  <li
                    key={entry.id}
                    className="flex items-start gap-3 rounded-xl bg-background/60 p-3"
                  >
                    <Checkbox
                      checked={entry.done}
                      aria-label={`Mark ${entry.title} complete`}
                      onCheckedChange={(checked) =>
                        setState((state) => ({
                          ...state,
                          tasks: state.tasks.map((item) =>
                            item.id === entry.id
                              ? (transitionTask(item, checked ? "completed" : "queued", {
                                  progress: checked
                                    ? "Marked complete by the user."
                                    : "Reopened by the user.",
                                }) ?? item)
                              : item,
                          ),
                        }))
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className={
                          entry.done
                            ? "text-sm text-muted-foreground line-through"
                            : "text-sm font-medium"
                        }
                      >
                        {entry.title}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {entry.due
                          ? new Date(entry.due).toLocaleTimeString([], {
                              hour: "numeric",
                              minute: "2-digit",
                            })
                          : ""}
                        {owner ? ` · ${owner.name}` : ""}
                      </p>
                    </div>
                    <button
                      aria-label={`Delete ${entry.title}`}
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() =>
                        setState((state) => ({
                          ...state,
                          tasks: state.tasks.filter((item) => item.id !== entry.id),
                        }))
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

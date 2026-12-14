import { createFileRoute } from "@tanstack/react-router";
import { useRef } from "react";
import { Check, X } from "lucide-react";
import { getAgent } from "@/lib/os/agents";
import { setState, useStore, type Approval } from "@/lib/os/store";
import { learnFromReject, recordDecision, runApproved } from "@/lib/os/runtime";
import { spec } from "@/lib/os/actions";
import { Orb } from "@/components/os/Orb";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/approvals")({
  head: () => ({
    meta: [
      { title: "Approvals — Agentic OS" },
      {
        name: "description",
        content: "Every action your agents want to take waits here for your yes or no.",
      },
      { property: "og:title", content: "Approvals — Agentic OS" },
      {
        property: "og:description",
        content: "Every action your agents want to take waits here for your yes or no.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Approvals,
});

const upd = (id: string, p: Partial<Approval>) =>
  setState((s) => ({
    ...s,
    approvals: s.approvals.map((a) => (a.id === id ? { ...a, ...p } : a)),
  }));

function Approvals() {
  const list = useStore((s) => s.approvals);
  const executing = useRef(new Set<string>());
  const pending = list.filter((a) => a.status === "pending");
  const past = list.filter((a) => a.status !== "pending").slice(0, 30);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Approvals</h1>
        <p className="text-muted-foreground">
          Nothing leaves your computer, gets sent, called, booked or paid until you approve it here.
        </p>
      </div>
      {pending.length === 0 && (
        <div className="glass flex items-center gap-4 rounded-[2rem] p-6 text-muted-foreground">
          <Orb hue={210} size={64} agentDetail="glasses" state="done" />
          <div>
            <p className="font-display font-semibold text-foreground">Nothing waiting.</p>
            <p className="text-sm">Kelly is napping. Enjoy the quiet.</p>
          </div>
        </div>
      )}
      {pending.map((a) => {
        const ag = getAgent(a.agent);
        return (
          <div
            key={a.id}
            className="glass rounded-[2rem] p-5"
            style={{ borderLeftWidth: 4, borderLeftColor: ag?.color ?? "#a855f7" }}
          >
            <div className="flex items-center gap-3">
              <Orb
                hue={ag?.hue ?? 0}
                size={32}
                agentDetail={ag?.detail}
                state={a.status === "approved" ? "working" : "idle"}
              />
              <div>
                <p className="font-semibold">{a.summary}</p>
                <p className="text-xs text-muted-foreground">
                  {ag?.name} · {spec(a.type)?.label ?? a.type}
                </p>
              </div>
            </div>
            <pre className="mt-3 overflow-x-auto rounded-xl bg-muted p-3 text-xs">
              {JSON.stringify(a.params, null, 2)}
            </pre>
            <div className="mt-3 flex gap-2">
              <Button
                className="rounded-full"
                onClick={async () => {
                  if (executing.current.has(a.id)) return;
                  executing.current.add(a.id);
                  upd(a.id, { status: "approved" });
                  recordDecision(a, true);
                  try {
                    const r = await runApproved(a);
                    upd(a.id, {
                      status: "done",
                      result: (r.ok ? "" : "Failed: ") + r.result.slice(0, 300),
                    });
                  } finally {
                    executing.current.delete(a.id);
                  }
                }}
              >
                <Check className="h-4 w-4" />
                Approve
              </Button>
              <Button
                variant="outline"
                className="rounded-full"
                onClick={() => {
                  recordDecision(a, false);
                  learnFromReject(a);
                  upd(a.id, { status: "rejected" });
                }}
              >
                <X className="h-4 w-4" />
                Reject
              </Button>
            </div>
          </div>
        );
      })}
      {past.length > 0 && (
        <section>
          <h2 className="mb-2 text-lg font-semibold">History</h2>
          <ul className="space-y-2">
            {past.map((a) => (
              <li
                key={a.id}
                className="glass flex justify-between gap-3 rounded-2xl px-4 py-2 text-sm"
              >
                <span className="truncate">
                  {getAgent(a.agent)?.name}: {a.summary}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {a.status}
                  {a.result ? " — " + a.result : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

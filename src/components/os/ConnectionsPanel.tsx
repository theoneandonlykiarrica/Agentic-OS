import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { integrationStatus } from "@/lib/os/integrations.functions";
import { setState, useStore } from "@/lib/os/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { AGENTS } from "@/lib/os/agents";

type Status = Awaited<ReturnType<typeof integrationStatus>>;
const LABELS: [keyof Status, string][] = [
  ["web", "Web search & reading (Cookie)"],
  ["gmail", "Gmail (Keisha)"],
  ["calendar", "Google Calendar (Keisha)"],
  ["phone", "Phone calls (Keisha)"],
  ["notion", "Notion (everyone)"],
  ["passcodeSet", "Owner passcode set"],
];

export function ConnectionsPanel() {
  const st = useStore((s) => s.settings);
  const servers = useStore((s) => s.mcpServers);
  const notionAgentPages = useStore((s) => s.notionAgentPages ?? {});
  const [status, setStatus] = useState<Status | null>(null);
  const [srv, setSrv] = useState({ name: "", url: "", token: "" });
  useEffect(() => {
    integrationStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);
  const set = (p: Partial<typeof st>) =>
    setState((s) => ({ ...s, settings: { ...s.settings, ...p } }));

  return (
    <>
      <section className="glass space-y-3 rounded-3xl p-5">
        <h2 className="text-lg font-semibold">Connected services</h2>
        <ul className="grid gap-1 text-sm sm:grid-cols-2">
          {LABELS.map(([k, l]) => (
            <li key={k} className="flex items-center gap-2">
              <span
                className={
                  status?.[k]
                    ? "h-2 w-2 rounded-full bg-success"
                    : "h-2 w-2 rounded-full bg-muted-foreground/40"
                }
              />
              {l}
            </li>
          ))}
        </ul>
        {status && LABELS.some(([k]) => !status[k]) && (
          <p className="rounded-2xl bg-muted p-3 text-xs text-muted-foreground">
            Running the app on your own computer? Open a terminal in the project folder and run{" "}
            <code className="font-semibold text-foreground">bun run setup</code>. It asks for each
            key once and signs you in to Google, then start with{" "}
            <code className="font-semibold text-foreground">bun run dev</code>.
          </p>
        )}
        <div>
          <Label>Owner passcode</Label>
          <Input
            type="password"
            value={st.passcode}
            onChange={(e) => set({ passcode: e.target.value })}
            placeholder="Same as your OWNER_PASSCODE secret"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Stops anyone else from using your inbox, calendar or phone through this app. Saved only
            in this browser.
          </p>
        </div>
        <div>
          <Label>Default Notion parent page ID</Label>
          <Input
            value={st.notionParentId}
            onChange={(e) => set({ notionParentId: e.target.value })}
            placeholder="32-character page ID or Notion page URL"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            Used when an agent has no configured workspace page. Notion publishing follows
            Autonomous research in Settings.
          </p>
        </div>
        <div className="space-y-2">
          <Label>Agent Notion workspace pages</Label>
          <p className="text-xs text-muted-foreground">
            Share only the project pages you want an agent to access with your Notion integration,
            then enter the parent page ID here. Kelly can search/read shared pages. With Autonomous
            research enabled, requested deliverables can publish automatically; huddle workers
            report in-thread and only the coordinator publishes the final page.
          </p>
          {AGENTS.map((agent) => (
            <div key={agent.id} className="grid items-center gap-2 sm:grid-cols-[140px_1fr]">
              <span className="text-sm font-medium">{agent.name}</span>
              <Input
                value={notionAgentPages[agent.id] ?? ""}
                onChange={(e) =>
                  setState((state) => ({
                    ...state,
                    notionAgentPages: {
                      ...state.notionAgentPages,
                      [agent.id]: e.target.value.trim(),
                    },
                  }))
                }
                placeholder="Page ID"
              />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label>Let agents look things up on their own</Label>
            <p className="text-xs text-muted-foreground">
              Allows other read-only lookups, including email/page reads and calendar checks.
              Autonomous research separately allows public web research and requested Notion
              deliverables to run automatically. Other writes still wait for you.
            </p>
          </div>
          <Switch checked={st.autoRead} onCheckedChange={(v) => set({ autoRead: v })} />
        </div>
      </section>
      <section className="glass space-y-3 rounded-3xl p-5">
        <h2 className="text-lg font-semibold">MCP servers (for Kelly)</h2>
        <p className="text-xs text-muted-foreground">
          Add any MCP server (Streamable HTTP). Kelly can list its tools anytime; running a tool
          needs your approval.
        </p>
        <ul className="space-y-1 text-sm">
          {servers.map((m, i) => (
            <li key={m.name + i} className="flex items-center gap-2">
              <b>{m.name}</b>
              <span className="truncate text-muted-foreground">{m.url}</span>
              <button
                className="ml-auto"
                aria-label="Remove server"
                onClick={() =>
                  setState((s) => ({ ...s, mcpServers: s.mcpServers.filter((_, j) => j !== i) }))
                }
              >
                <Trash2 className="h-4 w-4 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
        <div className="grid gap-2 sm:grid-cols-[1fr_2fr_1fr_auto]">
          <Input
            placeholder="Name"
            value={srv.name}
            onChange={(e) => setSrv({ ...srv, name: e.target.value })}
          />
          <Input
            placeholder="https://…/mcp"
            value={srv.url}
            onChange={(e) => setSrv({ ...srv, url: e.target.value })}
          />
          <Input
            placeholder="Token (optional)"
            type="password"
            value={srv.token}
            onChange={(e) => setSrv({ ...srv, token: e.target.value })}
          />
          <Button
            onClick={() => {
              if (!srv.name || !/^https?:\/\//.test(srv.url)) return;
              setState((s) => ({
                ...s,
                mcpServers: [
                  ...s.mcpServers,
                  { name: srv.name, url: srv.url, ...(srv.token ? { token: srv.token } : {}) },
                ],
              }));
              setSrv({ name: "", url: "", token: "" });
            }}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </section>
    </>
  );
}

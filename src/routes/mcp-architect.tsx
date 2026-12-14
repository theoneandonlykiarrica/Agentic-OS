import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { Copy, Loader2, Save, Sparkles, Upload } from "lucide-react";
import { draftMcpPlan } from "@/lib/os/mcp-architect.functions";
import {
  draftMcpLocal,
  prettySchema,
  toolsJson,
  type McpDraft,
  type McpDraftInput,
} from "@/lib/os/mcp-draft";
import { getState, setState, uid } from "@/lib/os/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Orb } from "@/components/os/Orb";

const DESC =
  "Describe a technology service, paste its docs, and get an MCP implementation plan and tool schemas.";
export const Route = createFileRoute("/mcp-architect")({
  head: () => ({
    meta: [
      { title: "MCP Architect — Agentic OS" },
      { name: "description", content: DESC },
      { property: "og:title", content: "MCP Architect — Agentic OS" },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: McpArchitect,
});

const copy = (t: string) =>
  void navigator.clipboard.writeText(t).then(() => toast.success("Copied"));

function McpArchitect() {
  const run = useServerFn(draftMcpPlan);
  const [form, setForm] = useState<McpDraftInput>({
    name: "",
    goal: "",
    docs: "",
    language: "typescript",
  });
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ draft: McpDraft; markdown: string } | null>(null);
  const [err, setErr] = useState("");
  const up = (p: Partial<McpDraftInput>) => setForm((f) => ({ ...f, ...p }));

  const submit = async () => {
    setBusy(true);
    setErr("");
    try {
      const st = getState().settings;
      const local = async () => {
        toast("Using your local model for this draft");
        setRes(await draftMcpLocal(form, { url: st.ollamaUrl, model: st.model }));
      };
      let r: Awaited<ReturnType<typeof run>> | null = null;
      try {
        r = await run({ data: { ...form, passcode: st.passcode } });
      } catch {
        r = null; // no connection to the app server (offline)
      }
      if (r?.ok) setRes({ draft: r.draft, markdown: r.markdown });
      else if (!r || ("offline" in r && r.offline)) await local();
      else setErr(r.error);
    } catch (e) {
      setErr(
        `${(e as Error).message} Online AI isn't available, and your local model couldn't finish the draft.`,
      );
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (!res) return;
    setState((s) => ({
      ...s,
      notes: [
        {
          id: uid(),
          agent: "Kelly",
          title: `MCP plan: ${form.name}`,
          body: res.markdown,
          at: Date.now(),
        },
        ...s.notes,
      ],
    }));
    toast.success("Saved to Engineering");
  };
  const loadFile = async (f: File | undefined) =>
    f && up({ docs: (await f.text()).slice(0, 60000) });

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex items-center gap-3">
        <Orb hue={210} size={36} />
        <div>
          <h1 className="text-3xl font-semibold">MCP Architect</h1>
          <p className="text-sm text-muted-foreground">
            With Kelly · drafts a plan and tool schemas from a service's docs
          </p>
        </div>
      </div>

      <section className="glass space-y-3 rounded-3xl p-5">
        <div className="grid gap-3 md:grid-cols-[1fr_auto]">
          <div>
            <Label htmlFor="svc">Service name</Label>
            <Input
              id="svc"
              value={form.name}
              onChange={(e) => up({ name: e.target.value })}
              placeholder="e.g. Linear, Stripe, my school's Canvas"
            />
          </div>
          <div>
            <Label>Language</Label>
            <div className="mt-1 flex gap-1">
              {(["typescript", "python"] as const).map((l) => (
                <Button
                  key={l}
                  size="sm"
                  variant={form.language === l ? "default" : "outline"}
                  className="rounded-full"
                  onClick={() => up({ language: l })}
                >
                  {l === "typescript" ? "TypeScript" : "Python"}
                </Button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <Label htmlFor="goal">What should the agents be able to do with it?</Label>
          <Textarea
            id="goal"
            rows={3}
            value={form.goal}
            onChange={(e) => up({ goal: e.target.value })}
            placeholder="e.g. List my open issues, create an issue, comment on one"
          />
        </div>
        <div>
          <div className="flex items-center justify-between">
            <Label htmlFor="docs">Documentation</Label>
            <label className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
              <Upload className="h-3 w-3" /> Load a file
              <input
                type="file"
                accept=".md,.txt,.json,.yaml,.yml,.html"
                className="hidden"
                onChange={(e) => void loadFile(e.target.files?.[0])}
              />
            </label>
          </div>
          <Textarea
            id="docs"
            rows={10}
            value={form.docs}
            onChange={(e) => up({ docs: e.target.value })}
            placeholder="Paste API docs, an OpenAPI spec, or example requests"
            className="font-mono text-xs"
          />
          <p className="mt-1 text-xs text-muted-foreground">
            {form.docs.length.toLocaleString()} / 60,000 characters
          </p>
        </div>
        {err && (
          <p className="text-sm text-destructive">
            {err}
            {/passcode/i.test(err) && (
              <>
                {" "}
                —{" "}
                <Link to="/settings" className="underline">
                  open Settings
                </Link>
              </>
            )}
          </p>
        )}
        <Button
          className="rounded-full"
          disabled={busy || !form.name.trim() || !form.docs.trim()}
          onClick={() => void submit()}
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
          {busy ? "Drafting… this can take a minute" : "Draft MCP plan"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Uses an online AI model when available (your docs are sent to it); otherwise your local
          model drafts it on your computer.
        </p>
      </section>

      {res && (
        <section className="glass space-y-4 rounded-3xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold">{form.name}</h2>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="rounded-full" onClick={save}>
                <Save className="h-4 w-4" />
                Save to Engineering
              </Button>
              <Button size="sm" className="rounded-full" asChild>
                <Link
                  to="/agent/$agentId"
                  params={{ agentId: "Kelly" }}
                  search={{
                    q: `Review this MCP plan with me and suggest improvements:\n\n${res.markdown.slice(0, 8000)}`,
                  }}
                >
                  Discuss with Kelly
                </Link>
              </Button>
            </div>
          </div>
          <Tabs defaultValue="plan">
            <TabsList>
              <TabsTrigger value="plan">Plan</TabsTrigger>
              <TabsTrigger value="tools">Tools ({res.draft.tools.length})</TabsTrigger>
              <TabsTrigger value="code">Server code</TabsTrigger>
              <TabsTrigger value="safety">Safety & testing</TabsTrigger>
            </TabsList>
            <TabsContent value="plan" className="space-y-3 text-sm">
              <p>{res.draft.summary}</p>
              <Block title="Transport" body={res.draft.transport} />
              <Block title="Auth" body={res.draft.auth} />
              <Block title="Architecture" body={res.draft.architecture} />
              {res.draft.resources.length > 0 && (
                <div>
                  <h3 className="font-semibold">Resources</h3>
                  <ul className="list-disc pl-5">
                    {res.draft.resources.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </TabsContent>
            <TabsContent value="tools" className="space-y-3">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => copy(toolsJson(res.draft))}
              >
                <Copy className="h-4 w-4" />
                Copy all schemas
              </Button>
              {res.draft.tools.map((t) => (
                <div key={t.name} className="rounded-2xl border border-border p-3 text-sm">
                  <div className="flex items-center gap-2">
                    <code className="font-semibold">{t.name}</code>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${t.kind === "write" ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"}`}
                    >
                      {t.kind === "write" ? "Needs your approval" : "Read-only"}
                    </span>
                  </div>
                  <p className="mt-1 text-muted-foreground">{t.description}</p>
                  <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-muted p-2 text-xs">
                    {prettySchema(t.inputSchema)}
                  </pre>
                </div>
              ))}
            </TabsContent>
            <TabsContent value="code" className="space-y-2">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => copy(res.draft.serverCode)}
              >
                <Copy className="h-4 w-4" />
                Copy code
              </Button>
              <pre className="max-h-[32rem] overflow-auto rounded-xl bg-muted p-3 text-xs">
                {res.draft.serverCode}
              </pre>
            </TabsContent>
            <TabsContent value="safety" className="space-y-3 text-sm">
              <div>
                <h3 className="font-semibold">Risks</h3>
                <ul className="list-disc pl-5">
                  {res.draft.risks.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </div>
              <Block title="Testing" body={res.draft.testing} />
            </TabsContent>
          </Tabs>
        </section>
      )}
    </div>
  );
}

function Block({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      <p className="whitespace-pre-wrap">{body}</p>
    </div>
  );
}

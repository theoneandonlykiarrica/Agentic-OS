import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, Plus, Trash2, Upload } from "lucide-react";
import { exportAll, importAll, setState, useStore, type Settings } from "@/lib/os/store";
import { checkOllama } from "@/lib/os/llm";
import { AGENTS } from "@/lib/os/agents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { ConnectionsPanel } from "@/components/os/ConnectionsPanel";
import { UserAvatar } from "@/components/os/UserAvatar";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings — Agentic OS" },
      { name: "description", content: "Your profile, guardrails, local model and voice settings." },
      { property: "og:title", content: "Settings — Agentic OS" },
      {
        property: "og:description",
        content: "Your profile, guardrails, local model and voice settings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

const set = (p: Partial<Settings>) =>
  setState((s) => ({ ...s, settings: { ...s.settings, ...p } }));

async function resizeAvatar(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Choose an image smaller than 10 MB.");
  const bitmap = await createImageBitmap(file);
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't prepare that image.");
  const scale = Math.max(size / bitmap.width, size / bitmap.height);
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  ctx.drawImage(bitmap, (size - width) / 2, (size - height) / 2, width, height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.82);
}

function SettingsPage() {
  const st = useStore((s) => s.settings);
  const profile = useStore((s) => s.profile);
  const guardrails = useStore((s) => s.guardrails);
  const [models, setModels] = useState<string[] | null | undefined>(undefined);
  const [rule, setRule] = useState("");
  useEffect(() => {
    void checkOllama(st.ollamaUrl).then(setModels);
  }, [st.ollamaUrl]);

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="text-3xl font-semibold">Settings</h1>
      <section className="glass space-y-3 rounded-3xl p-5">
        <h2 className="text-lg font-semibold">About you</h2>
        <div>
          <Label>Your name</Label>
          <Input value={st.userName} onChange={(e) => set({ userName: e.target.value })} />
        </div>
        <div className="flex items-center gap-4">
          <UserAvatar size={72} />
          <div className="space-y-2">
            <Label>Profile picture</Label>
            <div className="flex gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent">
                <Upload className="h-4 w-4" />
                Choose photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      set({ avatar: await resizeAvatar(file) });
                      toast.success("Profile picture updated");
                    } catch (error) {
                      toast.error((error as Error).message);
                    }
                  }}
                />
              </label>
              {st.avatar && (
                <Button type="button" variant="outline" onClick={() => set({ avatar: "" })}>
                  Remove
                </Button>
              )}
            </div>
          </div>
        </div>
        <div>
          <Label>Your goals, visions, routines, what to hold you accountable for</Label>
          <Textarea
            rows={7}
            value={profile}
            onChange={(e) => setState((s) => ({ ...s, profile: e.target.value }))}
            placeholder="e.g. I'm a CS student shipping a portfolio. Study 1h daily. Publish on Substack every Sunday. My doctor: Dr. Lee, (555) 123-4567…"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Every agent reads this. It never leaves your machine.
        </p>
      </section>
      <section className="glass space-y-3 rounded-3xl p-5">
        <h2 className="text-lg font-semibold">Guardrails</h2>
        <ul className="space-y-2">
          {guardrails.map((g, i) => (
            <li key={i} className="flex items-start gap-2 text-sm">
              <span className="flex-1">{g}</span>
              <button
                aria-label="Remove rule"
                onClick={() =>
                  setState((s) => ({ ...s, guardrails: s.guardrails.filter((_, j) => j !== i) }))
                }
              >
                <Trash2 className="h-4 w-4 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <Input value={rule} onChange={(e) => setRule(e.target.value)} placeholder="Add a rule…" />
          <Button
            onClick={() => {
              if (rule.trim()) {
                setState((s) => ({ ...s, guardrails: [...s.guardrails, rule.trim()] }));
                setRule("");
              }
            }}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Emails, calls, bookings, payments, and transactions always require approval. Public
          research and requested Notion deliverables follow the setting below.
        </p>
      </section>
      <section className="glass space-y-3 rounded-3xl p-5">
        <h2 className="text-lg font-semibold">Autonomous research</h2>
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="autonomous-research">
              Run public research and publish final Notion deliverables automatically
            </Label>
            <p className="text-xs text-muted-foreground">
              Web searches and page reads always run without approval. When this is on, agents also
              save notes, add reminders, save email drafts and publish requested deliverables to
              their Notion page without asking; in a huddle, only the coordinator publishes the
              final report. Sending email, calls, bookings, cancellations, payments and MCP tools
              still require approval.
            </p>
          </div>
          <Switch
            id="autonomous-research"
            checked={st.autonomousResearch}
            onCheckedChange={(v) => set({ autonomousResearch: v })}
          />
        </div>
      </section>
      <section className="glass space-y-3 rounded-3xl p-5">
        <h2 className="text-lg font-semibold">Local model (Ollama)</h2>
        <div>
          <Label>Server URL</Label>
          <Input value={st.ollamaUrl} onChange={(e) => set({ ollamaUrl: e.target.value })} />
        </div>
        <div>
          <Label>Model</Label>
          {models?.length ? (
            <select
              className="w-full rounded-md border bg-background p-2 text-sm"
              value={st.model}
              onChange={(e) => set({ model: e.target.value })}
            >
              {[st.model, ...models.filter((m) => m !== st.model)].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          ) : (
            <Input value={st.model} onChange={(e) => set({ model: e.target.value })} />
          )}
        </div>
        <p className="text-sm">
          {models === undefined ? (
            "Checking…"
          ) : models ? (
            <span className="text-success">Connected · {models.length} models installed</span>
          ) : (
            <span className="text-destructive">
              Not reachable. Run: OLLAMA_ORIGINS=* ollama serve
            </span>
          )}
        </p>
        <div className="space-y-3 border-t pt-3">
          <div>
            <h3 className="text-sm font-semibold">Model per agent</h3>
            <p className="text-xs text-muted-foreground">
              All agents use the default model above unless you choose an installed local model.
            </p>
          </div>
          {AGENTS.map((agent) => (
            <div key={agent.id}>
              <Label htmlFor={`agent-model-${agent.id}`}>{agent.name}</Label>
              {models?.length ? (
                <select
                  id={`agent-model-${agent.id}`}
                  className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
                  value={st.agentModels?.[agent.id] ?? ""}
                  onChange={(e) =>
                    set({
                      agentModels: {
                        ...st.agentModels,
                        [agent.id]: e.target.value || undefined,
                      },
                    })
                  }
                >
                  <option value="">Use default ({st.model})</option>
                  {[st.agentModels?.[agent.id], ...models]
                    .filter((model): model is string => Boolean(model))
                    .filter((model, index, all) => all.indexOf(model) === index)
                    .map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                </select>
              ) : (
                <Input
                  id={`agent-model-${agent.id}`}
                  value={st.agentModels?.[agent.id] ?? ""}
                  onChange={(e) =>
                    set({
                      agentModels: {
                        ...st.agentModels,
                        [agent.id]: e.target.value || undefined,
                      },
                    })
                  }
                  placeholder={`Use default (${st.model})`}
                />
              )}
            </div>
          ))}
          <div>
            <Label htmlFor="checker-model">Step checker</Label>
            <p className="text-xs text-muted-foreground">
              Checks each task step&apos;s work before it counts as done. A larger model here (for
              example qwen2.5:14b) catches unfinished work more reliably.
            </p>
            {models?.length ? (
              <select
                id="checker-model"
                className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
                value={st.checkerModel ?? ""}
                onChange={(e) => set({ checkerModel: e.target.value })}
              >
                <option value="">Use each agent&apos;s model</option>
                {[st.checkerModel, ...models]
                  .filter((model): model is string => Boolean(model))
                  .filter((model, index, all) => all.indexOf(model) === index)
                  .map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
              </select>
            ) : (
              <Input
                id="checker-model"
                value={st.checkerModel ?? ""}
                onChange={(e) => set({ checkerModel: e.target.value })}
                placeholder="Use each agent's model"
              />
            )}
          </div>
        </div>
      </section>
      <section className="glass space-y-3 rounded-3xl p-5">
        <h2 className="text-lg font-semibold">Voice</h2>
        <div className="flex items-center justify-between">
          <Label>Agents read replies aloud</Label>
          <Switch checked={st.autoSpeak} onCheckedChange={(v) => set({ autoSpeak: v })} />
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label>Offline speech recognition</Label>
            <p className="text-xs text-muted-foreground">
              Whisper speech recognition runs on your computer and downloads its model on first use.
              Off uses your browser&apos;s built-in recognition. Choose agent voice output
              separately below.
            </p>
          </div>
          <Switch
            checked={st.voiceEngine !== "system"}
            onCheckedChange={(v) =>
              set({
                voiceEngine: v ? "natural" : "system",
                ...(st.ttsEngine === "elevenlabs" ? {} : { ttsEngine: v ? "kokoro" : "system" }),
              })
            }
          />
        </div>
        <div>
          <Label htmlFor="tts-engine">Agent voice output</Label>
          <select
            id="tts-engine"
            className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
            value={st.ttsEngine}
            onChange={(e) =>
              set({
                ttsEngine:
                  e.target.value === "elevenlabs"
                    ? "elevenlabs"
                    : e.target.value === "system"
                      ? "system"
                      : "kokoro",
              })
            }
          >
            <option value="kokoro">Kokoro · natural and offline</option>
            <option value="system">System voice</option>
            <option value="elevenlabs">ElevenLabs · cloud voice</option>
          </select>
          <p className="mt-2 text-xs text-muted-foreground">
            ElevenLabs sends reply text to their service. Set ELEVENLABS_API_KEY and the five agent
            voice IDs with <code>bun run setup</code>; IDs are available in your ElevenLabs Voice
            Library. The key stays server-side.
          </p>
        </div>
      </section>
      <ConnectionsPanel />
      <section className="glass flex flex-wrap gap-2 rounded-3xl p-5">
        <Button
          variant="outline"
          onClick={() => {
            const b = new Blob([exportAll()], { type: "application/json" });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(b);
            a.download = "agentic-os-backup.json";
            a.click();
          }}
        >
          <Download className="h-4 w-4" />
          Export backup
        </Button>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-4 py-2 text-sm">
          <Upload className="h-4 w-4" />
          Import backup
          <input
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) {
                try {
                  importAll(await f.text());
                  toast.success("Restored");
                } catch {
                  toast.error("That file isn't an Agentic OS backup.");
                }
              }
            }}
          />
        </label>
      </section>
    </div>
  );
}

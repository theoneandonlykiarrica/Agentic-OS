import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";
import { AGENTS, type AgentId } from "@/lib/os/agents";
import { setState, uid, useStore, type Skill } from "@/lib/os/store";
import { Orb } from "@/components/os/Orb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

export const Route = createFileRoute("/skills")({
  head: () => ({
    meta: [
      { title: "Skills — Agentic OS" },
      { name: "description", content: "Reusable procedures assigned to your local agents." },
    ],
  }),
  component: SkillsPage,
});

const lines = (value: string) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const EMPTY: Omit<Skill, "id" | "at"> = {
  name: "",
  description: "",
  triggers: [],
  instructions: "",
  checklist: [],
  constraints: [],
  agents: [],
  enabled: true,
};

function SkillsPage() {
  const skills = useStore((s) => s.skills ?? []);
  const [draft, setDraft] = useState<Omit<Skill, "id" | "at">>(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);

  const reset = () => {
    setDraft(EMPTY);
    setEditing(null);
  };
  const save = () => {
    if (!draft.name.trim() || !draft.instructions.trim() || draft.agents.length === 0) return;
    const skill: Skill = {
      ...draft,
      name: draft.name.trim(),
      description: draft.description.trim(),
      instructions: draft.instructions.trim(),
      id: editing ?? uid(),
      at: Date.now(),
    };
    setState((state) => ({
      ...state,
      skills: editing
        ? state.skills.map((item) => (item.id === editing ? skill : item))
        : [skill, ...state.skills],
    }));
    reset();
  };
  const edit = (skill: Skill) => {
    setEditing(skill.id);
    setDraft({
      name: skill.name,
      description: skill.description,
      triggers: [...skill.triggers],
      instructions: skill.instructions,
      checklist: [...skill.checklist],
      constraints: [...skill.constraints],
      agents: [...skill.agents],
      enabled: skill.enabled,
    });
  };
  const toggleAgent = (id: AgentId) =>
    setDraft((current) => ({
      ...current,
      agents: current.agents.includes(id)
        ? current.agents.filter((agent) => agent !== id)
        : [...current.agents, id],
    }));

  return (
    <div className="max-w-5xl space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Skills Library</h1>
        <p className="text-muted-foreground">
          Reusable procedures that activate automatically when a matching task reaches an assigned
          agent.
        </p>
      </div>

      <section className="glass space-y-4 rounded-3xl p-5">
        <h2 className="text-lg font-semibold">{editing ? "Edit skill" : "Create skill"}</h2>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label>Name</Label>
            <Input
              value={draft.name}
              onChange={(e) => setDraft((current) => ({ ...current, name: e.target.value }))}
              placeholder="Substack Long-Form Polisher"
            />
          </div>
          <div>
            <Label>Trigger phrases, comma-separated</Label>
            <Input
              value={draft.triggers.join(", ")}
              onChange={(e) =>
                setDraft((current) => ({
                  ...current,
                  triggers: e.target.value
                    .split(",")
                    .map((trigger) => trigger.trim())
                    .filter(Boolean),
                }))
              }
              placeholder="substack, essay, article"
            />
          </div>
        </div>
        <div>
          <Label>Description</Label>
          <Input
            value={draft.description}
            onChange={(e) => setDraft((current) => ({ ...current, description: e.target.value }))}
          />
        </div>
        <div>
          <Label>Instructions</Label>
          <Textarea
            rows={5}
            value={draft.instructions}
            onChange={(e) => setDraft((current) => ({ ...current, instructions: e.target.value }))}
            placeholder="Explain the procedure and desired outcome."
          />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <Label>Checklist, one item per line</Label>
            <Textarea
              rows={4}
              value={draft.checklist.join("\n")}
              onChange={(e) =>
                setDraft((current) => ({ ...current, checklist: lines(e.target.value) }))
              }
            />
          </div>
          <div>
            <Label>Constraints, one item per line</Label>
            <Textarea
              rows={4}
              value={draft.constraints.join("\n")}
              onChange={(e) =>
                setDraft((current) => ({ ...current, constraints: lines(e.target.value) }))
              }
            />
          </div>
        </div>
        <div>
          <Label>Assigned agents</Label>
          <div className="mt-2 flex flex-wrap gap-2">
            {AGENTS.map((agent) => (
              <button
                key={agent.id}
                type="button"
                aria-pressed={draft.agents.includes(agent.id)}
                onClick={() => toggleAgent(agent.id)}
                className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${draft.agents.includes(agent.id) ? "border-primary bg-primary/10" : "border-border opacity-70"}`}
              >
                <Orb hue={agent.hue} size={18} />
                {agent.name}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between">
          <Label>Enabled</Label>
          <Switch
            checked={draft.enabled}
            onCheckedChange={(enabled) => setDraft((current) => ({ ...current, enabled }))}
          />
        </div>
        <div className="flex gap-2">
          <Button
            className="rounded-full"
            onClick={save}
            disabled={!draft.name.trim() || !draft.instructions.trim() || !draft.agents.length}
          >
            <Save className="h-4 w-4" />
            {editing ? "Save changes" : "Add skill"}
          </Button>
          {editing && (
            <Button variant="outline" className="rounded-full" onClick={reset}>
              Cancel
            </Button>
          )}
        </div>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        {skills.length === 0 && (
          <p className="glass rounded-2xl p-5 text-muted-foreground">No skills yet.</p>
        )}
        {skills.map((skill) => (
          <article key={skill.id} className="glass space-y-3 rounded-2xl p-4">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold">{skill.name}</h3>
                <p className="text-sm text-muted-foreground">{skill.description}</p>
              </div>
              <Switch
                checked={skill.enabled}
                onCheckedChange={(enabled) =>
                  setState((state) => ({
                    ...state,
                    skills: state.skills.map((item) =>
                      item.id === skill.id ? { ...item, enabled } : item,
                    ),
                  }))
                }
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Triggers: {skill.triggers.join(", ") || "none"}
            </p>
            <div className="flex flex-wrap gap-1">
              {skill.agents.map((id) => {
                const agent = AGENTS.find((item) => item.id === id);
                return agent ? (
                  <span key={id} className="rounded-full bg-muted px-2 py-1 text-xs">
                    {agent.name}
                  </span>
                ) : null;
              })}
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() => edit(skill)}
              >
                <Plus className="h-3.5 w-3.5" />
                Edit
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-full"
                onClick={() =>
                  setState((state) => ({
                    ...state,
                    skills: state.skills.filter((item) => item.id !== skill.id),
                  }))
                }
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </Button>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

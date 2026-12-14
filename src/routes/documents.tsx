import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { FileText, Loader2, Trash2, Upload } from "lucide-react";
import { AGENTS } from "@/lib/os/agents";
import { useStore } from "@/lib/os/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Orb } from "@/components/os/Orb";

const DESC =
  "Upload PDFs, Word docs and text files for your agents to read. Files stay on your computer.";
export const Route = createFileRoute("/documents")({
  head: () => ({
    meta: [
      { title: "Documents — Agentic OS" },
      { name: "description", content: DESC },
      { property: "og:title", content: "Documents — Agentic OS" },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Documents,
});

const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`);

function Documents() {
  const docs = useStore((s) => s.docs);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<Record<string, string>>({});
  const input = useRef<HTMLInputElement>(null);
  const nav = useNavigate();

  const upload = async (files: File[]) => {
    setBusy(true);
    const { addDoc } = await import("@/lib/os/docs");
    for (const f of files) {
      try {
        const m = await addDoc(f);
        toast.success(`Read ${m.name}`);
      } catch (e) {
        toast.error((e as Error).message);
      }
    }
    setBusy(false);
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl font-semibold">Documents</h1>
        <p className="text-muted-foreground">
          PDFs, Word (.docx), notes, code and data files. They're read on this device and never
          uploaded.
        </p>
      </div>
      <label
        className="glass flex cursor-pointer flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-border p-8 text-center"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void upload([...e.dataTransfer.files]);
        }}
      >
        {busy ? <Loader2 className="h-6 w-6 animate-spin" /> : <Upload className="h-6 w-6" />}
        <span className="font-semibold">
          {busy ? "Reading…" : "Drop files here or tap to choose"}
        </span>
        <span className="text-xs text-muted-foreground">
          PDF · DOCX · TXT · MD · CSV · JSON · code
        </span>
        <input
          ref={input}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void upload([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </label>
      {docs.length === 0 && <p className="text-sm text-muted-foreground">No documents yet.</p>}
      <ul className="space-y-3">
        {docs.map((d) => (
          <li key={d.id} className="glass space-y-3 rounded-2xl p-4">
            <div className="flex items-center gap-3">
              <FileText className="h-5 w-5 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{d.name}</p>
                <p className="text-xs text-muted-foreground">
                  {size(d.size)} · {d.chars.toLocaleString()} characters · {d.parts} part
                  {d.parts > 1 ? "s" : ""}
                </p>
              </div>
              <button
                aria-label={`Delete ${d.name}`}
                onClick={async () => (await import("@/lib/os/docs")).deleteDoc(d.id)}
              >
                <Trash2 className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
            <Input
              value={ask[d.id] ?? ""}
              onChange={(e) => setAsk({ ...ask, [d.id]: e.target.value })}
              placeholder="What should they look for? (optional)"
            />
            <div className="flex flex-wrap gap-2">
              {AGENTS.map((a) => (
                <Button
                  key={a.id}
                  size="sm"
                  variant="outline"
                  className="rounded-full"
                  onClick={() =>
                    void nav({
                      to: "/agent/$agentId",
                      params: { agentId: a.id },
                      search: {
                        q: ask[d.id]?.trim() || "Please read this and tell me what matters.",
                        doc: d.id,
                      },
                    })
                  }
                >
                  <Orb hue={a.hue} size={16} /> Ask {a.name}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Read-only link to a local project folder via the File System Access API (Chrome/Edge).
// We only ever request "read" permission — Kelly can review but cannot write files.
import { useState } from "react";
import { FileCode, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { isSensitiveCodePath } from "@/lib/os/code-folder";

type FH = {
  kind: "file" | "directory";
  name: string;
  getFile?: () => Promise<File>;
  values?: () => AsyncIterable<FH>;
};
const MAX_FILES = 400;
async function walkCodeFolder(dir: FH) {
  const out: { path: string; h: FH }[] = [];
  let truncated = false;
  async function walk(directory: FH, prefix = "") {
    for await (const h of directory.values!()) {
      if (isSensitiveCodePath(h.name)) continue;
      if (out.length >= MAX_FILES) {
        truncated = true;
        break;
      }
      const path = prefix + h.name;
      if (h.kind === "directory") await walk(h, path + "/");
      else out.push({ path, h });
    }
  }
  await walk(dir);
  return { files: out, truncated };
}

export function CodeFolder({ onReview }: { onReview: (prompt: string) => void }) {
  const [files, setFiles] = useState<{ path: string; h: FH }[]>([]);
  const [err, setErr] = useState("");
  const [truncated, setTruncated] = useState(false);
  const pick = async () => {
    const w = window as unknown as { showDirectoryPicker?: (o: { mode: string }) => Promise<FH> };
    if (!w.showDirectoryPicker) {
      setErr(
        "Your browser doesn't support folder access. Use Chrome or Edge, or paste code in chat.",
      );
      return;
    }
    try {
      const result = await walkCodeFolder(await w.showDirectoryPicker({ mode: "read" }));
      setFiles(result.files);
      setTruncated(result.truncated);
      setErr("");
    } catch {
      /* cancelled */
    }
  };
  const review = async (f: { path: string; h: FH }) => {
    const text = (await (await f.h.getFile!()).text()).slice(0, 12000);
    onReview(
      `Review this file (read-only, suggest diffs, do not claim to change it): \`${f.path}\`\n\n\`\`\`\n${text}\n\`\`\``,
    );
  };
  return (
    <div className="space-y-3">
      <div className="glass rounded-2xl p-4 text-sm">
        <p>
          Link a project folder (e.g. the one open in VS Code). Access is <b>read-only</b>: Kelly
          reviews and suggests, never edits.
        </p>
        <Button className="mt-3 rounded-full" onClick={() => void pick()}>
          <FolderOpen className="h-4 w-4" />
          Link folder
        </Button>
        {err && <p className="mt-2 text-destructive">{err}</p>}
        {truncated && (
          <p className="mt-2 text-xs text-muted-foreground">
            Folder listing stopped at 400 files. Some files may not be visible.
          </p>
        )}
      </div>
      <ul className="grid gap-1 md:grid-cols-2">
        {files.map((f) => (
          <li key={f.path}>
            <button
              onClick={() => void review(f)}
              className="flex w-full items-center gap-2 truncate rounded-lg px-2 py-1 text-left text-sm hover:bg-accent"
            >
              <FileCode className="h-4 w-4 shrink-0" />
              {f.path}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

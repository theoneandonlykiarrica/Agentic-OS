// Pure helpers for uploaded documents (testable, no browser APIs).
export const PART_CHARS = 6000; // one "part" an agent reads at a time; keeps small local models in context
export const MAX_CHARS = 2_000_000;

export interface DocMeta {
  id: string;
  name: string;
  kind: "pdf" | "word" | "text";
  size: number;
  chars: number;
  parts: number;
  at: number;
}

export const partCount = (chars: number) => Math.max(1, Math.ceil(chars / PART_CHARS));

/** Part n (1-based) of the text, clamped to the valid range. */
export function docPart(text: string, n: number) {
  const parts = partCount(text.length);
  const p = Math.min(Math.max(1, Math.floor(n) || 1), parts);
  return { part: p, parts, text: text.slice((p - 1) * PART_CHARS, p * PART_CHARS) };
}

export function kindOf(name: string, mime: string): DocMeta["kind"] | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (ext === "docx") return "word";
  if (mime.startsWith("text/") || TEXT_EXT.has(ext)) return "text";
  return null;
}
const TEXT_EXT = new Set(
  "txt md markdown csv tsv json yaml yml toml xml html htm css js jsx ts tsx py rb go rs java kt swift c h cpp cs php sh sql ini log env rst tex".split(
    " ",
  ),
);

/** The message an agent receives when you share a document: header + the first part. */
export function docMessage(
  d: Pick<DocMeta, "id" | "name" | "parts">,
  firstPart: string,
  ask: string,
) {
  const more =
    d.parts > 1
      ? `\nThis is part 1 of ${d.parts}. To read more, use read_document with {"id":"${d.id}","part":2} (and so on).`
      : "";
  return `${ask || "Please read this and tell me what matters."}\n\n[document "${d.name}" id=${d.id}]${more}\n\`\`\`\n${firstPart}\n\`\`\``;
}

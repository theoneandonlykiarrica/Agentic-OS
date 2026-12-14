// Uploaded documents. Text is extracted IN THE BROWSER (pdf.js, mammoth) so files never leave your
// computer. Full text lives in IndexedDB (big); the list lives in the main store (small).
import { setState, uid } from "./store";
import { docPart, kindOf, MAX_CHARS, partCount, type DocMeta } from "./docs-core";

const DB = "agentic-os-docs";
function db(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("text");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idb<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const d = await db();
  return new Promise((res, rej) => {
    const q = fn(d.transaction("text", mode).objectStore("text"));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}

async function extract(file: File, kind: DocMeta["kind"]): Promise<string> {
  if (kind === "text") return file.text();
  if (kind === "word") {
    const mammoth = (await import("mammoth/mammoth.browser.js")) as unknown as {
      extractRawText: (o: { arrayBuffer: ArrayBuffer }) => Promise<{ value: string }>;
    };
    return (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value;
  }
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const c = await (await pdf.getPage(i)).getTextContent();
    pages.push(`--- page ${i} ---\n` + c.items.map((it) => ("str" in it ? it.str : "")).join(" "));
  }
  const out = pages.join("\n\n");
  if (out.replace(/--- page \d+ ---/g, "").trim().length < 20)
    throw new Error("This PDF looks like scanned images with no text. Try a text-based PDF.");
  return out;
}

export async function addDoc(file: File): Promise<DocMeta> {
  const kind = kindOf(file.name, file.type);
  if (!kind) throw new Error(`Can't read ${file.name}. Use PDF, Word (.docx) or a text/code file.`);
  const text = (await extract(file, kind)).slice(0, MAX_CHARS);
  const meta: DocMeta = {
    id: uid(),
    name: file.name,
    kind,
    size: file.size,
    chars: text.length,
    parts: partCount(text.length),
    at: Date.now(),
  };
  await idb("readwrite", (s) => s.put(text, meta.id));
  setState((s) => ({ ...s, docs: [meta, ...s.docs] }));
  return meta;
}

export async function getDocText(id: string): Promise<string | null> {
  return ((await idb("readonly", (s) => s.get(id))) as string | undefined) ?? null;
}
export async function readDocPart(id: string, n: number) {
  const t = await getDocText(id);
  return t == null ? null : docPart(t, n);
}
export async function deleteDoc(id: string) {
  await idb("readwrite", (s) => s.delete(id));
  setState((s) => ({ ...s, docs: s.docs.filter((d) => d.id !== id) }));
}

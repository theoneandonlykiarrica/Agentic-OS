// Guards autonomous Notion publishing against empty or placeholder pages.
// Small local models often write the report in chat and put a stub like
// "This page will contain a report…" in params.body; this repairs or rejects that.
export const MIN_NOTION_BODY = 200;

const PLACEHOLDER =
  /\b(?:will (?:contain|include|be added)|to be (?:added|filled|completed|written)|coming soon|placeholder|tbd|lorem ipsum|see (?:above|below|chat)|details (?:below|to follow)|\.\.\.$)/i;

const asText = (v: unknown): string =>
  typeof v === "string"
    ? v
    : Array.isArray(v)
      ? v.map(asText).filter(Boolean).join("\n\n")
      : v && typeof v === "object"
        ? Object.entries(v as Record<string, unknown>)
            .map(([k, x]) => `${k}\n${asText(x)}`)
            .join("\n\n")
        : "";

const flat = (t: string) => t.replace(/\s+/g, " ").trim();

export function isThinBody(body: string) {
  const t = flat(body);
  return t.length < MIN_NOTION_BODY || (PLACEHOLDER.test(t) && t.length < 600);
}

export type PreparedNotion =
  { ok: true; params: Record<string, unknown>; repaired: boolean } | { ok: false; reason: string };

/** Normalizes body aliases, fills a thin body from the agent's written findings, or rejects it. */
export function prepareNotionParams(
  params: Record<string, unknown>,
  replyText: string,
): PreparedNotion {
  const raw =
    asText(params["body"]) ||
    asText(params["content"]) ||
    asText(params["markdown"]) ||
    asText(params["text"]);
  const { content: _c, markdown: _m, text: _t, ...rest } = params;
  const title = asText(params["title"]).trim();
  if (!isThinBody(raw)) return { ok: true, params: { ...rest, title, body: raw }, repaired: false };

  const prose = replyText.trim();
  if (!isThinBody(prose)) {
    const keep = flat(raw) && !PLACEHOLDER.test(flat(raw)) ? `${raw.trim()}\n\n` : "";
    return { ok: true, params: { ...rest, title, body: keep + prose }, repaired: true };
  }
  return {
    ok: false,
    reason: `Notion page NOT created: the page body had only ${flat(raw).length} characters${
      PLACEHOLDER.test(flat(raw)) ? " of placeholder text" : ""
    }. Put the complete report (all findings, details and source links, at least ${MIN_NOTION_BODY} characters) in params.body of a new notion_create_page action. Do not describe the page in chat instead.`,
  };
}

const URL_RE = /https?:\/\/[^\s)\]>"'`]+/g;
const IMAGE_RE = /\.(?:png|jpe?g|gif|webp|svg)(?:\?|$)/i;

/** URLs returned by web_search / read_url tool results in the given text. */
export function sourceUrls(text: string) {
  const urls = text
    .split("[tool result]")
    .slice(1)
    .filter((chunk) => /^[^\n]*\((?:web_search|read_url)\):/.test(chunk))
    .flatMap((chunk) => chunk.match(URL_RE) ?? [])
    .map((url) => url.replace(/[.,;:]+$/, ""))
    .filter((url) => !IMAGE_RE.test(url));
  return [...new Set(urls)].slice(0, 20);
}

/** Appends a Sources section listing lookup URLs the report body doesn't already cite. */
export function withSources(body: string, urls: string[]) {
  const missing = urls.filter((url) => !body.includes(url));
  if (!missing.length) return body;
  const list = missing.map((url) => `- ${url}`).join("\n");
  return /^#+\s*sources\b/im.test(body)
    ? `${body.trimEnd()}\n${list}`
    : `${body.trimEnd()}\n\n## Sources\n\n${list}`;
}

export const notionUrlFrom = (result: string) =>
  result.match(/Created Notion page (\S+?)\.?(?:\s|$)/)?.[1];

/** Small models split one report into several page requests; fold them into one page with a section per request. */
export function mergeNotionActions<T extends { summary: string; params: Record<string, unknown> }>(
  actions: T[],
): T {
  const [first, ...rest] = actions;
  const bodyOf = (p: Record<string, unknown>) =>
    (
      asText(p["body"]) ||
      asText(p["content"]) ||
      asText(p["markdown"]) ||
      asText(p["text"])
    ).trim();
  const body = [
    bodyOf(first!.params),
    ...rest.map((a) => `## ${String(a.params["title"] || a.summary)}\n\n${bodyOf(a.params)}`),
  ]
    .filter(Boolean)
    .join("\n\n");
  const images = actions.flatMap((a) =>
    Array.isArray(a.params["images"]) ? a.params["images"] : [],
  );
  const { content: _c, markdown: _m, text: _t, ...params } = first!.params;
  return { ...first!, params: { ...params, body, ...(images.length ? { images } : {}) } };
}

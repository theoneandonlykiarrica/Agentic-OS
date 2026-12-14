// Implementations of every connected tool. Pure server code; called by integrations.functions.ts.
import { call, isConnected } from "./providers";

type P = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const clip = (t: string, n = 6000) => (t.length > n ? t.slice(0, n) + "\n…(truncated)" : t);

export function isPrivateUrl(url: URL) {
  return (
    ["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(url.hostname) ||
    /^10\.|^127\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\./.test(url.hostname)
  );
}

export function htmlToText(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Web (Cookie) ----------
async function webSearch(p: P) {
  const query = s(p["query"]);
  const searx = process.env["SEARXNG_URL"]; // self-hosted, no-key option
  if (!isConnected("firecrawl") && searx) {
    const r = await fetch(`${searx}/search?format=json&q=${encodeURIComponent(query)}`);
    const j = (await r.json()) as { results: { title: string; url: string; content: string }[] };
    return j.results
      .slice(0, 6)
      .map((x, i) => `${i + 1}. ${x.title}\n${x.url}\n${x.content}`)
      .join("\n\n");
  }
  const j = await call<{
    data:
      | { title?: string; url: string; description?: string; markdown?: string }[]
      | { web?: { title?: string; url: string; description?: string }[] };
  }>("firecrawl", "/v2/search", { json: { query, limit: 5 } });
  const rows = Array.isArray(j.data) ? j.data : (j.data.web ?? []);
  return (
    rows
      .map((x, i) => `${i + 1}. ${x.title ?? ""}\n${x.url}\n${x.description ?? ""}`)
      .join("\n\n") || "No results."
  );
}
async function readUrl(p: P) {
  const url = s(p["url"]);
  const searx = process.env["SEARXNG_URL"];
  if (!isConnected("firecrawl") && searx) {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error("Give a valid http(s) URL");
    }
    if (!["http:", "https:"].includes(parsed.protocol))
      throw new Error("Only http(s) URLs can be read");
    if (isPrivateUrl(parsed)) throw new Error("Private and local URLs cannot be read");
    const r = await fetch(parsed.toString(), {
      headers: { "user-agent": "agentic-os" },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`URL returned ${r.status}`);
    const html = await r.text();
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? parsed.toString();
    const body = htmlToText(html);
    return clip(`# ${title.replace(/\s+/g, " ").trim()}\n\n${body}`);
  }
  const j = await call<{ data: { markdown?: string; metadata?: { title?: string } } }>(
    "firecrawl",
    "/v2/scrape",
    {
      json: { url: s(p["url"]), formats: ["markdown"], onlyMainContent: true },
    },
  );
  return clip(`# ${j.data.metadata?.title ?? s(p["url"])}\n\n${j.data.markdown ?? ""}`);
}

// ---------- GitHub pull requests (Kelly) ----------
// Public repos work without a key; set GITHUB_TOKEN for private ones.
async function githubPr(p: P) {
  const m = s(p["url"]).match(/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/);
  if (!m)
    throw new Error("Give a GitHub pull request link like https://github.com/owner/repo/pull/12");
  const base = `https://api.github.com/repos/${m[1]}/${m[2]}/pulls/${m[3]}`;
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "agentic-os",
  };
  const tok = process.env["GITHUB_TOKEN"];
  if (tok) headers["authorization"] = `Bearer ${tok}`;
  const get = async <T>(u: string) => {
    const r = await fetch(u, { headers });
    if (!r.ok)
      throw new Error(
        `GitHub ${r.status}: ${r.status === 404 ? "not found (private repos need GITHUB_TOKEN)" : await r.text()}`,
      );
    return (await r.json()) as T;
  };
  const pr = await get<{
    title: string;
    body: string | null;
    user: { login: string };
    additions: number;
    deletions: number;
    changed_files: number;
  }>(base);
  const files = await get<
    { filename: string; status: string; additions: number; deletions: number; patch?: string }[]
  >(`${base}/files?per_page=100`);
  const list = files
    .map((f) => `- ${f.filename} (${f.status}, +${f.additions}/-${f.deletions})`)
    .join("\n");
  let patches = "";
  for (const f of [...files].sort(
    (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
  )) {
    if (patches.length > 20000) break;
    patches += `\n### ${f.filename}\n${(f.patch ?? "(binary or too large)").slice(0, 3000)}\n`;
  }
  return clip(
    `# PR: ${pr.title} by ${pr.user.login}\n${pr.changed_files} files, +${pr.additions}/-${pr.deletions}\n\n${pr.body ?? ""}\n\n## Files\n${list}\n\n## Biggest diffs\n${patches}`,
    26000,
  );
}

// ---------- Gmail (Keisha) ----------
const b64 = (str: string) =>
  btoa(Array.from(new TextEncoder().encode(str), (b) => String.fromCharCode(b)).join(""));
const isAscii = (v: string) => Array.from(v, (c) => c.codePointAt(0) ?? 0).every((n) => n <= 0x7f);
const hdr = (v: string) => (isAscii(v) ? v : `=?UTF-8?B?${b64(v)}?=`);
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function rawEmail(to: string, subject: string, text: string) {
  if (/[\r\n]/.test(to + subject)) throw new Error("Invalid recipient or subject");
  const bd = crypto.randomUUID();
  const mail = [
    `To: ${to}`,
    `Subject: ${hdr(subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${bd}"`,
    "",
    `--${bd}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "",
    text,
    `--${bd}`,
    'Content-Type: text/html; charset="UTF-8"',
    "",
    esc(text).replace(/\r?\n/g, "<br>\r\n"),
    `--${bd}--`,
  ].join("\r\n");
  return b64(mail).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
type GMsg = {
  id: string;
  snippet?: string;
  labelIds?: string[];
  payload?: {
    mimeType?: string;
    headers?: { name: string; value: string }[];
    body?: { data?: string };
    parts?: GMsg["payload"][];
  };
};
const H = (m: GMsg, n: string) =>
  m.payload?.headers?.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value ?? "";
async function gmailSearch(p: P) {
  const q = s(p["query"]) || "in:inbox newer_than:2d";
  const list = await call<{ messages?: { id: string }[] }>(
    "google_mail",
    `/users/me/messages?maxResults=8&q=${encodeURIComponent(q)}`,
  );
  const ids = (list.messages ?? []).map((m) => m.id);
  const metas = await Promise.all(
    ids
      .slice(0, 8)
      .map((id) =>
        call<GMsg>(
          "google_mail",
          `/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
        ),
      ),
  );
  return (
    metas
      .map(
        (m) =>
          `• [${m.id}] ${H(m, "Date")} — ${H(m, "From")}\n  ${H(m, "Subject")}\n  ${m.snippet ?? ""}`,
      )
      .join("\n") || "No matching emails."
  );
}
function bodyText(pl: GMsg["payload"]): string {
  if (!pl) return "";
  if (pl.parts?.length) {
    const orderedParts = [
      ...pl.parts.filter((part) => part.mimeType === "text/plain"),
      ...pl.parts.filter((part) => part.mimeType !== "text/plain"),
    ];
    for (const part of orderedParts) {
      const body = bodyText(part);
      if (body) return body;
    }
  }
  if (!pl.body?.data) return "";
  const base64 = pl.body.data.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "="));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
async function gmailRead(p: P) {
  const id = s(p["id"]).trim();
  if (!id || id.includes("message id"))
    throw new Error("Search Gmail first and pass an actual message ID from the results.");
  const m = await call<GMsg>(
    "google_mail",
    `/users/me/messages/${encodeURIComponent(id)}?format=full`,
  );
  return clip(
    `From: ${H(m, "From")}\nSubject: ${H(m, "Subject")}\nDate: ${H(m, "Date")}\n\n${bodyText(m.payload).replace(/<[^>]+>/g, "")}`,
  );
}
async function gmailReadRecent(p: P) {
  const query = s(p["query"]).trim() || "in:inbox newer_than:2d";
  const requested = Number(p["maxResults"] ?? 3);
  const limit = Number.isFinite(requested) ? Math.min(3, Math.max(1, Math.floor(requested))) : 3;
  const list = await call<{ messages?: { id: string }[] }>(
    "google_mail",
    `/users/me/messages?maxResults=${limit}&q=${encodeURIComponent(query)}`,
  );
  const ids = (list.messages ?? []).slice(0, limit).map((message) => message.id);
  if (!ids.length) return "No matching emails.";

  const messages = await Promise.all(
    ids.map((id) =>
      call<GMsg>("google_mail", `/users/me/messages/${encodeURIComponent(id)}?format=full`),
    ),
  );
  return clip(
    messages
      .map(
        (message, index) =>
          `Email ${index + 1}\nFrom: ${H(message, "From")}\nSubject: ${H(message, "Subject")}\nDate: ${H(message, "Date")}\n\n${bodyText(message.payload).replace(/<[^>]+>/g, "")}`,
      )
      .join("\n\n---\n\n"),
    18000,
  );
}
async function sendEmail(p: P) {
  const r = await call<{ id: string }>("google_mail", "/users/me/messages/send", {
    json: { raw: rawEmail(s(p["to"]), s(p["subject"]), s(p["body"])) },
  });
  return `Sent (message ${r.id}).`;
}
async function draftEmail(p: P) {
  const r = await call<{ id: string }>("google_mail", "/users/me/drafts", {
    json: { message: { raw: rawEmail(s(p["to"]), s(p["subject"]), s(p["body"])) } },
  });
  return `Draft saved in Gmail (draft ${r.id}).`;
}

// ---------- Calendar (Keisha) ----------
type Ev = {
  id: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  location?: string;
};
async function calendarList(p: P) {
  const from = s(p["from"]) || new Date().toISOString();
  const to = s(p["to"]) || new Date(Date.now() + 7 * 864e5).toISOString();
  const j = await call<{ items?: Ev[] }>(
    "google_calendar",
    `/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=20&timeMin=${encodeURIComponent(from)}&timeMax=${encodeURIComponent(to)}`,
  );
  return (
    (j.items ?? [])
      .map(
        (e) =>
          `• [${e.id}] ${e.start?.dateTime ?? e.start?.date} — ${e.summary ?? "(no title)"}${e.location ? " @ " + e.location : ""}`,
      )
      .join("\n") || "Nothing scheduled."
  );
}
async function bookAppointment(p: P) {
  const start = new Date(s(p["start"]) || s(p["when"]));
  if (isNaN(start.getTime())) throw new Error("Need a valid start time");
  const end = p["end"]
    ? new Date(s(p["end"]))
    : new Date(start.getTime() + Number(p["minutes"] ?? 60) * 60000);
  const e = await call<Ev>("google_calendar", "/calendars/primary/events", {
    json: {
      summary: s(p["title"]) || "Appointment",
      description: s(p["notes"]),
      location: s(p["location"]),
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
    },
  });
  return `Booked "${e.summary}" on ${start.toLocaleString()} (event ${e.id}).`;
}
async function cancelAppointment(p: P) {
  await call(
    "google_calendar",
    `/calendars/primary/events/${encodeURIComponent(s(p["eventId"] ?? p["id"]))}`,
    { method: "DELETE" },
  );
  return "Event cancelled.";
}

// ---------- Phone (Keisha) ----------
const xml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
async function callPhone(p: P) {
  const from = process.env["TWILIO_PHONE_NUMBER"];
  if (!from)
    throw new Error("Set the TWILIO_PHONE_NUMBER secret (your Twilio number, e.g. +15551234567).");
  const twiml = `<Response><Say voice="Polly.Joanna-Neural">${xml(s(p["script"]))}</Say><Record maxLength="120" playBeep="false" transcribe="true"/></Response>`;
  const r = await call<{ sid: string }>("twilio", "/Calls.json", {
    form: { To: s(p["phone"] ?? p["number"]), From: from, Twiml: twiml },
  });
  return `Calling now (call ${r.sid}). Keisha reads the script, then records the reply — check "recent calls" for the recording.`;
}
async function callsList() {
  const [calls, recs] = await Promise.all([
    call<{
      calls: {
        sid: string;
        from: string;
        to: string;
        direction: string;
        status: string;
        start_time: string;
        duration: string;
      }[];
    }>("twilio", "/Calls.json?PageSize=10"),
    call<{ recordings: { call_sid: string; sid: string; duration: string }[] }>(
      "twilio",
      "/Recordings.json?PageSize=20",
    ),
  ]);
  return (
    calls.calls
      .map((c) => {
        const rec = recs.recordings.find((r) => r.call_sid === c.sid);
        return `• ${c.start_time} ${c.direction} ${c.from} → ${c.to} (${c.status}, ${c.duration}s)${rec ? ` — voicemail/recording ${rec.sid}` : ""}`;
      })
      .join("\n") || "No calls yet."
  );
}

// ---------- Notion (everyone) ----------
type NPage = {
  id: string;
  url?: string;
  object: string;
  properties?: Record<string, { type: string; title?: { plain_text: string }[] }>;
};
const titleOf = (pg: NPage & { title?: unknown }) => {
  const rich = (x: unknown) =>
    Array.isArray(x) ? x.map((t: { plain_text?: string }) => t.plain_text ?? "").join("") : "";
  if (Array.isArray(pg.title)) return rich(pg.title) || "(untitled)";
  const prop = Object.values(pg.properties ?? {}).find((v) => v.type === "title");
  return rich(prop?.title) || "(untitled)";
};
async function notionSearch(p: P) {
  const j = await call<{ results: NPage[] }>("notion", "/search", {
    json: { query: s(p["query"]), page_size: 10 },
  });
  return (
    j.results.map((r) => `• [${r.id}] ${titleOf(r)} (${r.object}) ${r.url ?? ""}`).join("\n") ||
    "Nothing found — make sure the page is shared with the integration."
  );
}
async function notionRead(p: P) {
  const j = await call<{ results: { type: string; [k: string]: unknown }[] }>(
    "notion",
    `/blocks/${s(p["id"])}/children?page_size=100`,
  );
  const text = j.results
    .map((b) => {
      const rt = (b[b.type] as { rich_text?: { plain_text: string }[] } | undefined)?.rich_text;
      return rt ? rt.map((t) => t.plain_text).join("") : "";
    })
    .filter(Boolean)
    .join("\n");
  return clip(text || "(empty page)");
}

function notionExternalUrl(value: unknown, label: string, httpsOnly = false) {
  if (typeof value !== "string" || value.length > 2000)
    throw new Error(`${label} must be a URL no longer than 2000 characters`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid public URL`);
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (
    (httpsOnly ? url.protocol !== "https:" : !["https:", "http:"].includes(url.protocol)) ||
    url.username ||
    url.password ||
    isPrivateUrl(url) ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".localhost")
  ) {
    throw new Error(`${label} must be a public ${httpsOnly ? "HTTPS" : "HTTP(S)"} URL`);
  }
  return url.toString();
}

export function buildNotionPageChildren(body: string, rawImages: unknown = []) {
  if (!Array.isArray(rawImages)) throw new Error("Notion images must be a list");
  if (rawImages.length > 40) throw new Error("A Notion vision board can contain at most 40 images");

  const images = rawImages.map((value, index) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error(`Notion image ${index + 1} must be an object`);
    const image = value as Record<string, unknown>;
    if (image["caption"] !== undefined && typeof image["caption"] !== "string")
      throw new Error(`Notion image ${index + 1} caption must be text`);
    if (image["sourceUrl"] !== undefined && typeof image["sourceUrl"] !== "string")
      throw new Error(`Notion image ${index + 1} sourceUrl must be text`);
    return {
      url: notionExternalUrl(image["url"], `Notion image ${index + 1}`, true),
      caption: (image["caption"] as string | undefined)?.slice(0, 2000),
      sourceUrl:
        image["sourceUrl"] === undefined
          ? undefined
          : notionExternalUrl(image["sourceUrl"], `Notion image ${index + 1} sourceUrl`),
    };
  });
  const paragraphs = body
    .split(/\n{2,}/)
    .slice(0, Math.min(90, 99 - images.length))
    .map((text) => ({
      object: "block",
      type: "paragraph",
      paragraph: { rich_text: [{ type: "text", text: { content: text.slice(0, 1900) } }] },
    }));
  const imageBlocks = images.map(({ url, caption, sourceUrl }) => {
    const richText = [];
    if (caption) richText.push({ type: "text", text: { content: caption } });
    if (sourceUrl) {
      if (caption) richText.push({ type: "text", text: { content: " " } });
      richText.push({ type: "text", text: { content: "Source", link: { url: sourceUrl } } });
    }
    return {
      object: "block",
      type: "image",
      image: {
        type: "external",
        external: { url },
        caption: richText,
      },
    };
  });
  return [...paragraphs, ...imageBlocks];
}

// Models often invent image URLs (e.g. vendor.com/logo.png); keep only ones that load as images.
async function verifiedImages(raw: unknown) {
  if (!Array.isArray(raw)) return { images: raw, dropped: 0 };
  const checks = await Promise.all(
    raw.map(async (image) => {
      const url =
        image && typeof image === "object" ? (image as Record<string, unknown>)["url"] : undefined;
      if (typeof url !== "string") return true;
      try {
        notionExternalUrl(url, "image", true);
        const res = await fetch(url, {
          method: "HEAD",
          redirect: "follow",
          signal: AbortSignal.timeout(5000),
        });
        const ok = res.ok
          ? res
          : await fetch(url, {
              method: "GET",
              redirect: "follow",
              signal: AbortSignal.timeout(5000),
            });
        return ok.ok && (ok.headers.get("content-type") ?? "").startsWith("image/");
      } catch {
        return false;
      }
    }),
  );
  const images = raw.filter((_, i) => checks[i]);
  return { images, dropped: raw.length - images.length };
}

async function notionCreate(p: P) {
  const parentId = s(p["parentId"]) || process.env["NOTION_PARENT_PAGE_ID"] || s(p["parent"]) || "";
  const id = parentId.match(/[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0]?.replace(/-/g, "");
  if (!id) throw new Error("Set a Notion parent page ID in Settings or bun run setup");
  if (!/^[0-9a-f]{32}$/i.test(id)) throw new Error("Invalid Notion parent page ID");
  const body = s(p["body"]).trim();
  const { images, dropped } = await verifiedImages(p["images"]);
  if (!body && !(Array.isArray(images) && images.length))
    throw new Error("Notion page body is empty; include the full report in params.body");
  const children = buildNotionPageChildren(body, images);
  const r = await call<NPage>("notion", "/pages", {
    json: {
      parent: { page_id: id },
      properties: { title: { title: [{ text: { content: s(p["title"]) } }] } },
      children,
    },
  });
  return `Created Notion page ${r.url ?? r.id}.${
    dropped ? ` Skipped ${dropped} image${dropped === 1 ? "" : "s"} that could not be loaded.` : ""
  }`;
}

// ---------- MCP (Kelly) — Streamable HTTP JSON-RPC client ----------
async function mcp(p: P, method: string, params: unknown) {
  const url = s(p["serverUrl"]);
  if (!/^https?:\/\//.test(url)) throw new Error("MCP server URL must be http(s)");
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (p["token"]) headers["Authorization"] = `Bearer ${s(p["token"])}`;
  const rpc = async (body: unknown, sid?: string) => {
    const r = await fetch(url, {
      method: "POST",
      headers: sid ? { ...headers, "Mcp-Session-Id": sid } : headers,
      body: JSON.stringify(body),
    });
    const t = await r.text();
    if (!r.ok) throw new Error(`MCP ${r.status}: ${t.slice(0, 300)}`);
    const line = t.includes("data:")
      ? t
          .split("\n")
          .filter((l) => l.startsWith("data:"))
          .pop()!
          .slice(5)
      : t;
    return {
      json: line.trim() ? JSON.parse(line) : {},
      sid: r.headers.get("Mcp-Session-Id") ?? sid,
    };
  };
  const init = await rpc({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "agentic-os", version: "1.0" },
    },
  });
  await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, init.sid ?? undefined).catch(
    () => undefined,
  );
  const out = await rpc({ jsonrpc: "2.0", id: 2, method, params }, init.sid ?? undefined);
  if (out.json.error) throw new Error(`MCP error: ${JSON.stringify(out.json.error)}`);
  return out.json.result as Record<string, unknown>;
}
async function mcpListTools(p: P) {
  const r = await mcp(p, "tools/list", {});
  return (r["tools"] as { name: string; description?: string }[])
    .map((t) => `• ${t.name} — ${t.description ?? ""}`)
    .join("\n");
}
async function mcpCall(p: P) {
  const r = await mcp(p, "tools/call", {
    name: s(p["tool"]),
    arguments: (p["arguments"] as object) ?? {},
  });
  const content = (r["content"] as { type: string; text?: string }[] | undefined) ?? [];
  return clip(content.map((c) => c.text ?? `[${c.type}]`).join("\n") || JSON.stringify(r));
}

export const TOOLS: Record<string, (p: P) => Promise<string>> = {
  web_search: webSearch,
  read_url: readUrl,
  github_pr: githubPr,
  gmail_search: gmailSearch,
  gmail_read: gmailRead,
  gmail_read_recent: gmailReadRecent,
  send_email: sendEmail,
  draft_email: draftEmail,
  calendar_list: calendarList,
  book_appointment: bookAppointment,
  cancel_appointment: cancelAppointment,
  call_phone: callPhone,
  calls_list: callsList,
  notion_search: notionSearch,
  notion_read: notionRead,
  notion_create_page: notionCreate,
  mcp_list_tools: mcpListTools,
  mcp_call: mcpCall,
};

export function status() {
  return {
    web: isConnected("firecrawl") || !!process.env["SEARXNG_URL"],
    gmail: isConnected("google_mail"),
    calendar: isConnected("google_calendar"),
    phone: isConnected("twilio") && !!process.env["TWILIO_PHONE_NUMBER"],
    notion: isConnected("notion"),
    passcodeSet: !!process.env["OWNER_PASSCODE"],
  };
}

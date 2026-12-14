// Server-only provider access. Two modes per service, picked automatically:
//  1. Lovable connector gateway (when LOVABLE_API_KEY + the connector key exist) — used while hosted on Lovable.
//  2. Direct provider API with your own credentials — used when you run the code outside Lovable.
// Only imported from server function handlers; never from browser code.

const GW = "https://connector-gateway.lovable.dev";
const env = (k: string) => process.env[k];

export type Service = "firecrawl" | "google_mail" | "google_calendar" | "notion" | "twilio";

const PUBLIC_READ_TOOLS = new Set(["web_search", "read_url", "github_pr"]);

export function requiresOwnerPasscode(toolType: string) {
  return !PUBLIC_READ_TOOLS.has(toolType);
}

interface Target {
  url: string;
  headers: Record<string, string>;
  googleRefresh?: boolean; // access token is minted from GOOGLE_REFRESH_TOKEN at call time
}

// Self-hosted Google: a refresh token (from `bun run setup`) never expires; we swap it for
// short-lived access tokens and cache them until shortly before they expire.
let gTok: { value: string; exp: number } | null = null;
async function googleAccessToken(): Promise<string> {
  if (gTok && gTok.exp > Date.now() + 60_000) return gTok.value;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env("GOOGLE_CLIENT_ID") ?? "",
      client_secret: env("GOOGLE_CLIENT_SECRET") ?? "",
      refresh_token: env("GOOGLE_REFRESH_TOKEN") ?? "",
      grant_type: "refresh_token",
    }).toString(),
  });
  const j = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !j.access_token)
    throw new Error(
      `Google sign-in expired or was revoked (${j.error ?? res.status}). Run: bun run setup`,
    );
  gTok = { value: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 };
  return gTok.value;
}

function target(service: Service, path: string): Target {
  const lovable = env("LOVABLE_API_KEY");
  const gwKey: Record<Service, string> = {
    firecrawl: "FIRECRAWL_API_KEY",
    google_mail: "GOOGLE_MAIL_API_KEY",
    google_calendar: "GOOGLE_CALENDAR_API_KEY",
    notion: "NOTION_API_KEY",
    twilio: "TWILIO_API_KEY",
  };
  const key = env(gwKey[service]);
  if (lovable && key) {
    const base: Record<Service, string> = {
      firecrawl: `${GW}/firecrawl`,
      google_mail: `${GW}/google_mail/gmail/v1`,
      google_calendar: `${GW}/google_calendar/calendar/v3`,
      notion: `${GW}/notion/v1`,
      twilio: `${GW}/twilio`,
    };
    const h: Record<string, string> = {
      Authorization: `Bearer ${lovable}`,
      "X-Connection-Api-Key": key,
    };
    if (service === "notion") h["Notion-Version"] = "2025-09-03";
    return { url: base[service] + path, headers: h };
  }
  // Direct mode (self-hosted). See README "Running outside Lovable".
  switch (service) {
    case "firecrawl":
      if (!key) break;
      return {
        url: "https://api.firecrawl.dev" + path,
        headers: { Authorization: `Bearer ${key}` },
      };
    case "notion": {
      const t = env("NOTION_TOKEN");
      if (!t) break;
      return {
        url: "https://api.notion.com/v1" + path,
        headers: { Authorization: `Bearer ${t}`, "Notion-Version": "2025-09-03" },
      };
    }
    case "google_mail":
    case "google_calendar": {
      const b =
        service === "google_mail"
          ? "https://gmail.googleapis.com/gmail/v1"
          : "https://www.googleapis.com/calendar/v3";
      if (env("GOOGLE_REFRESH_TOKEN") && env("GOOGLE_CLIENT_ID") && env("GOOGLE_CLIENT_SECRET"))
        return { url: b + path, headers: {}, googleRefresh: true };
      const t = env("GOOGLE_ACCESS_TOKEN"); // legacy: short-lived token pasted by hand
      if (!t) break;
      return { url: b + path, headers: { Authorization: `Bearer ${t}` } };
    }
    case "twilio": {
      const sid = env("TWILIO_ACCOUNT_SID"),
        tok = env("TWILIO_AUTH_TOKEN");
      if (!sid || !tok) break;
      return {
        url: `https://api.twilio.com/2010-04-01/Accounts/${sid}${path}`,
        headers: { Authorization: `Basic ${btoa(`${sid}:${tok}`)}` },
      };
    }
  }
  throw new Error(
    `${service} is not connected. Connect it in Lovable, or run \`bun run setup\` on your computer (see README).`,
  );
}

export function isConnected(service: Service) {
  try {
    target(service, "/");
    return true;
  } catch {
    return false;
  }
}

export async function call<T = unknown>(
  service: Service,
  path: string,
  init: { method?: string; json?: unknown; form?: Record<string, string> } = {},
): Promise<T> {
  const t = target(service, path);
  const headers = { ...t.headers };
  if (t.googleRefresh) headers["Authorization"] = `Bearer ${await googleAccessToken()}`;
  let body: string | undefined;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  }
  if (init.form) {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(init.form).toString();
  }
  const res = await fetch(t.url, {
    method: init.method ?? (body ? "POST" : "GET"),
    headers,
    ...(body ? { body } : {}),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${service} request failed [${res.status}]: ${text.slice(0, 400)}`);
  return (text ? JSON.parse(text) : {}) as T;
}

/** Checks the owner passcode so nobody else can drive your inbox/phone through the published app. */
export function requireOwner(passcode: string | undefined) {
  const expected = env("OWNER_PASSCODE");
  if (!expected) throw new Error("Set the OWNER_PASSCODE secret before using connected services.");
  if (!passcode || passcode.length !== expected.length)
    throw new Error("Wrong passcode. Enter it in Settings.");
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ passcode.charCodeAt(i);
  if (diff) throw new Error("Wrong passcode. Enter it in Settings.");
}

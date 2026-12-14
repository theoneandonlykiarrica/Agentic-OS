#!/usr/bin/env bun
// One-time setup for running Agentic OS on your own computer.
// Asks for each key once, signs you in to Google (renews itself after that), and writes .env.
// Run: bun run setup      (re-run any time; press Enter to keep a saved value)
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ENV = ".env";
const cur: Record<string, string> = {};
if (existsSync(ENV))
  for (const l of readFileSync(ENV, "utf8").split("\n")) {
    const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) cur[m[1]!] = m[2]!.replace(/^"|"$/g, "");
  }

const ask = (key: string, label: string, secret = true) => {
  const has = cur[key]
    ? secret
      ? " [saved — Enter to keep]"
      : ` [${cur[key]}]`
    : " [Enter to skip]";
  const v = (prompt(`${label}${has}:`) ?? "").trim();
  if (v) cur[key] = v;
};

console.log(
  "\n== Agentic OS setup ==\nEverything stays in .env on this computer (it's git-ignored).\n",
);
ask("OWNER_PASSCODE", "Owner passcode (type the same one in Settings)");
ask("FIRECRAWL_API_KEY", "Firecrawl key for web search (firecrawl.dev, starts with fc-)");
ask("SEARXNG_URL", "…or a self-hosted SearXNG URL instead (optional)", false);
ask("ELEVENLABS_API_KEY", "ElevenLabs API key for cloud voice output (optional)");
ask("ELEVENLABS_VOICE_ID_KELLY", "Kelly's ElevenLabs voice ID (optional)", false);
ask("ELEVENLABS_VOICE_ID_STANLEY", "Stanley's ElevenLabs voice ID (optional)", false);
ask("ELEVENLABS_VOICE_ID_KEISHA", "Keisha's ElevenLabs voice ID (optional)", false);
ask("ELEVENLABS_VOICE_ID_COOKIE", "Cookie's ElevenLabs voice ID (optional)", false);
ask("ELEVENLABS_VOICE_ID_TYRONE", "Tyrone's ElevenLabs voice ID (optional)", false);
ask("NOTION_TOKEN", "Notion integration token (notion.so/my-integrations; share pages with it)");
ask("NOTION_PARENT_PAGE_ID", "Default Notion parent page ID or URL (optional)", false);
ask("TWILIO_ACCOUNT_SID", "Twilio Account SID (optional)", false);
ask("TWILIO_AUTH_TOKEN", "Twilio Auth Token (optional)");
ask("TWILIO_PHONE_NUMBER", "Twilio phone number, e.g. +15551234567 (optional)", false);

const doGoogle = (prompt("\nSign in to Google for Gmail + Calendar now? (y/N):") ?? "")
  .toLowerCase()
  .startsWith("y");
if (doGoogle) {
  console.log(`
Google needs a free "OAuth client" from your own Google Cloud project (one time):
  1. console.cloud.google.com → create a project → enable "Gmail API" and "Google Calendar API"
  2. APIs & Services → OAuth consent screen → External, add yourself as a Test user
  3. Credentials → Create credentials → OAuth client ID → type "Desktop app"
`);
  ask("GOOGLE_CLIENT_ID", "Google OAuth client ID", false);
  ask("GOOGLE_CLIENT_SECRET", "Google OAuth client secret");
  if (cur["GOOGLE_CLIENT_ID"] && cur["GOOGLE_CLIENT_SECRET"]) {
    const scopes = [
      "https://www.googleapis.com/auth/gmail.readonly",
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/gmail.compose",
      "https://www.googleapis.com/auth/calendar.events",
    ].join(" ");
    let resolve!: (code: string) => void;
    const got = new Promise<string>((r) => (resolve = r));
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        const code = new URL(req.url).searchParams.get("code");
        if (code) resolve(code);
        return new Response(code ? "Signed in. You can close this tab." : "Missing code", {
          status: code ? 200 : 400,
        });
      },
    });
    const redirect = `http://127.0.0.1:${server.port}`;
    const url =
      "https://accounts.google.com/o/oauth2/v2/auth?" +
      new URLSearchParams({
        client_id: cur["GOOGLE_CLIENT_ID"],
        redirect_uri: redirect,
        response_type: "code",
        scope: scopes,
        access_type: "offline",
        prompt: "consent",
      });
    console.log(`\nOpen this link to sign in:\n${url}\n`);
    try {
      Bun.spawn([
        process.platform === "darwin"
          ? "open"
          : process.platform === "win32"
            ? "explorer"
            : "xdg-open",
        url,
      ]);
    } catch {
      /* user opens it manually */
    }
    const code = await got;
    server.stop();
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: cur["GOOGLE_CLIENT_ID"],
        client_secret: cur["GOOGLE_CLIENT_SECRET"]!,
        redirect_uri: redirect,
        grant_type: "authorization_code",
      }),
    });
    const j = (await res.json()) as { refresh_token?: string; error_description?: string };
    if (j.refresh_token) {
      cur["GOOGLE_REFRESH_TOKEN"] = j.refresh_token;
      delete cur["GOOGLE_ACCESS_TOKEN"];
      console.log("Google connected. It renews itself from now on.");
    } else console.log(`Google sign-in failed: ${j.error_description ?? res.status}`);
  }
}

writeFileSync(
  ENV,
  Object.entries(cur)
    .map(([k, v]) => `${k}="${v}"`)
    .join("\n") + "\n",
);
console.log(`\nSaved ${ENV}. Start the app with: bun run dev\n`);

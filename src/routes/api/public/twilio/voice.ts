// Twilio "A call comes in" webhook. Point your Twilio number's Voice webhook at
// https://<your-app>/api/public/twilio/voice. Keisha greets the caller and takes a message;
// recordings + transcripts stay in your Twilio account and show up in Keisha's "recent calls".
// Returns only static TwiML — no private data — so it is safe as a public route.
import { createFileRoute } from "@tanstack/react-router";

const twiml = () => {
  const name = process.env["OWNER_DISPLAY_NAME"] ?? "my owner";
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="Polly.Joanna-Neural">Hi, you've reached Keisha, the assistant for ${name.replace(/[<&>]/g, "")}. They can't pick up right now. Please leave your name, number and reason for calling after the tone, and I'll make sure they get it.</Say><Record maxLength="120" transcribe="true"/><Say voice="Polly.Joanna-Neural">Thank you. Goodbye.</Say></Response>`;
};
const res = () => new Response(twiml(), { headers: { "content-type": "text/xml" } });

export const Route = createFileRoute("/api/public/twilio/voice")({
  server: { handlers: { POST: res, GET: res } },
});

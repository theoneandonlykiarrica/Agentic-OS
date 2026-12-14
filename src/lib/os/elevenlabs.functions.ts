import { createServerFn } from "@tanstack/react-start";
import type { AgentId } from "./agents";

const voiceEnv: Record<AgentId, string> = {
  Kelly: "ELEVENLABS_VOICE_ID_KELLY",
  Stanley: "ELEVENLABS_VOICE_ID_STANLEY",
  Keisha: "ELEVENLABS_VOICE_ID_KEISHA",
  Cookie: "ELEVENLABS_VOICE_ID_COOKIE",
  Tyrone: "ELEVENLABS_VOICE_ID_TYRONE",
};

const isAgentId = (value: unknown): value is AgentId =>
  value === "Kelly" ||
  value === "Stanley" ||
  value === "Keisha" ||
  value === "Cookie" ||
  value === "Tyrone";

export const generateElevenLabsSpeech = createServerFn({ method: "POST" })
  .inputValidator((value: unknown) => {
    if (!value || typeof value !== "object") throw new Error("Invalid voice request.");
    const data = value as Record<string, unknown>;
    if (
      typeof data["passcode"] !== "string" ||
      !isAgentId(data["agentId"]) ||
      typeof data["text"] !== "string" ||
      !data["text"].trim() ||
      data["text"].length > 1800
    )
      throw new Error("Invalid voice request.");
    return {
      passcode: data["passcode"],
      agentId: data["agentId"],
      text: data["text"],
    };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/server/providers");
    requireOwner(data.passcode);

    const apiKey = process.env["ELEVENLABS_API_KEY"];
    const voiceId = process.env[voiceEnv[data.agentId]];
    if (!apiKey || !voiceId)
      throw new Error(`Set ELEVENLABS_API_KEY and ${voiceEnv[data.agentId]} in .env.`);

    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "content-type": "application/json",
          accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: data.text,
          model_id: "eleven_multilingual_v2",
          voice_settings: { stability: 0.5, similarity_boost: 0.75 },
        }),
        signal: AbortSignal.timeout(30000),
      },
    );
    if (!response.ok) {
      const details = (await response.text()).slice(0, 300);
      throw new Error(`ElevenLabs request failed [${response.status}]: ${details}`);
    }

    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 8_000_000) throw new Error("ElevenLabs audio response was too large.");
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    return { audioBase64: btoa(binary), mimeType: "audio/mpeg" };
  });

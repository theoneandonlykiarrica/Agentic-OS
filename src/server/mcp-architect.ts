// Server-only: drafts an MCP implementation plan with the Lovable AI Gateway.
import { GatewayError, streamResponse } from "@lovable.dev/ai-gateway";
import {
  MCP_DRAFT_SCHEMA,
  MCP_INSTRUCTIONS,
  mcpUserPrompt,
  toMarkdown,
  type McpDraft,
  type McpDraftInput,
} from "@/lib/os/mcp-draft";

export async function draftMcp(
  input: McpDraftInput,
): Promise<
  { ok: true; draft: McpDraft; markdown: string } | { ok: false; error: string; offline?: boolean }
> {
  const lang =
    input.language === "python"
      ? "Python (official `mcp` SDK / FastMCP)"
      : "TypeScript (`@modelcontextprotocol/sdk`)";
  if (!process.env["LOVABLE_API_KEY"])
    return { ok: false, offline: true, error: "Online AI isn't set up here." };
  try {
    const stream = await streamResponse({
      model: "openai/gpt-6-astra",
      instructions: MCP_INSTRUCTIONS,
      input: [{ role: "user", content: mcpUserPrompt(input) }],
      text: {
        format: { type: "json_schema", name: "mcp_draft", schema: MCP_DRAFT_SCHEMA, strict: true },
      },
    });
    let text = "";
    for await (const ev of stream) {
      if (ev.type === "response.output_text.delta") text += ev.delta;
      else if (ev.type === "response.refusal.delta")
        return { ok: false, error: "The model declined this request." };
    }
    const draft = JSON.parse(text) as McpDraft;
    return { ok: true, draft, markdown: toMarkdown(input, draft) };
  } catch (e) {
    if (e instanceof GatewayError) {
      if (e.code === "network_error" || e.httpStatus === undefined)
        return { ok: false, offline: true, error: "Can't reach the online AI." };
      console.error("mcp draft gateway error", e.code, e.ids);
      if (e.httpStatus === 402)
        return { ok: false, error: "Out of AI credits. Add credits and try again." };
      if (e.httpStatus === 429)
        return { ok: false, error: "Too many requests right now. Wait a minute and try again." };
      return { ok: false, error: "The AI service couldn't finish the draft. Try again." };
    }
    console.error(e);
    return { ok: false, error: "The draft came back in an unexpected shape. Try again." };
  }
}

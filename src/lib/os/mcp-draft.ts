// Shared (browser-safe) shapes for the MCP Architect.
export interface McpDraftInput {
  name: string;
  goal: string;
  docs: string;
  language: "typescript" | "python";
}
export interface McpTool {
  name: string;
  description: string;
  kind: "read" | "write";
  inputSchema: string;
}
export interface McpDraft {
  summary: string;
  transport: string;
  auth: string;
  architecture: string;
  tools: McpTool[];
  resources: string[];
  serverCode: string;
  testing: string;
  risks: string[];
}

export function prettySchema(s: string): string {
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

export function toolsJson(d: McpDraft): string {
  return JSON.stringify(
    d.tools.map((t) => {
      let inputSchema: unknown = t.inputSchema;
      try {
        inputSchema = JSON.parse(t.inputSchema);
      } catch {
        /* keep string */
      }
      return {
        name: t.name,
        description: t.description,
        inputSchema,
        requiresApproval: t.kind === "write",
      };
    }),
    null,
    2,
  );
}

export function toMarkdown(i: McpDraftInput, d: McpDraft): string {
  const lang = i.language === "python" ? "python" : "ts";
  return [
    `## ${i.name} — MCP plan`,
    d.summary,
    `### Transport\n${d.transport}`,
    `### Auth\n${d.auth}`,
    `### Architecture\n${d.architecture}`,
    `### Tools\n${d.tools.map((t) => `- **${t.name}** (${t.kind === "write" ? "needs approval" : "read-only"}): ${t.description}`).join("\n")}`,
    "```json\n" + toolsJson(d) + "\n```",
    d.resources.length ? `### Resources\n${d.resources.map((r) => `- ${r}`).join("\n")}` : "",
    `### Server code\n\`\`\`${lang}\n${d.serverCode}\n\`\`\``,
    `### Testing\n${d.testing}`,
    `### Risks\n${d.risks.map((r) => `- ${r}`).join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export const MCP_DRAFT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "summary",
    "transport",
    "auth",
    "architecture",
    "tools",
    "resources",
    "serverCode",
    "testing",
    "risks",
  ],
  properties: {
    summary: { type: "string" },
    transport: { type: "string" },
    auth: { type: "string" },
    architecture: { type: "string" },
    tools: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "description", "kind", "inputSchema"],
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          kind: { type: "string", enum: ["read", "write"] },
          inputSchema: {
            type: "string",
            description: "JSON Schema object for the tool input, as a JSON string",
          },
        },
      },
    },
    resources: { type: "array", items: { type: "string" } },
    serverCode: { type: "string" },
    testing: { type: "string" },
    risks: { type: "array", items: { type: "string" } },
  },
} as const;

export const MCP_INSTRUCTIONS =
  "You are a senior AI engineer who designs Model Context Protocol (MCP) servers. Produce a precise, buildable plan grounded ONLY in the provided documentation; mark assumptions explicitly. Tool names are snake_case. Every inputSchema is a valid JSON Schema object string with properties, required and descriptions. Tools that only fetch or look up data are kind=read. Classify any tool that sends, creates, updates, deletes, pays or calls as kind=write (must require human approval). Prefer least-privilege auth and keep secrets in env vars. serverCode is a complete runnable server file.";

export function mcpUserPrompt(i: McpDraftInput): string {
  const lang =
    i.language === "python"
      ? "Python (official `mcp` SDK / FastMCP)"
      : "TypeScript (`@modelcontextprotocol/sdk`)";
  return `Service: ${i.name}\nLanguage: ${lang}\n\nWhat I want:\n${i.goal}\n\nDocumentation:\n${i.docs.slice(0, 60000)}`;
}

/** Offline fallback: same plan, drafted by the local Ollama model in the browser. */
export async function draftMcpLocal(
  i: McpDraftInput,
  opts: { url: string; model: string },
): Promise<{ draft: McpDraft; markdown: string }> {
  const res = await fetch(`${opts.url}/api/chat`, {
    method: "POST",
    body: JSON.stringify({
      model: opts.model,
      stream: false,
      format: MCP_DRAFT_SCHEMA,
      messages: [
        { role: "system", content: MCP_INSTRUCTIONS + " Reply with JSON only." },
        { role: "user", content: mcpUserPrompt(i) },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Local model error ${res.status}. Is Ollama running?`);
  const j = (await res.json()) as { message?: { content?: string } };
  const draft = JSON.parse(j.message?.content ?? "{}") as McpDraft;
  draft.tools ??= [];
  draft.resources ??= [];
  draft.risks ??= [];
  return { draft, markdown: toMarkdown(i, draft) };
}

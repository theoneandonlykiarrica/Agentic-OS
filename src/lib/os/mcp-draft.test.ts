import { toolsJson, type McpDraft } from "./mcp-draft";

const d: McpDraft = {
  summary: "",
  transport: "",
  auth: "",
  architecture: "",
  resources: [],
  serverCode: "",
  testing: "",
  risks: [],
  tools: [
    { name: "list_issues", description: "", kind: "read", inputSchema: '{"type":"object"}' },
    { name: "create_issue", description: "", kind: "write", inputSchema: '{"type":"object"}' },
  ],
};

test("write tools require approval, read tools don't", () => {
  const t = JSON.parse(toolsJson(d)) as { name: string; requiresApproval: boolean }[];
  expect(t.find((x) => x.name === "create_issue")?.requiresApproval).toBe(true);
  expect(t.find((x) => x.name === "list_issues")?.requiresApproval).toBe(false);
});

import { ACTIONS, isRead, shouldAutoRunRead } from "./actions";
import { AGENTS } from "./agents";
import { resolveMcpServer } from "./executors";

test("writes stay write-classified so autonomy can grant narrow exceptions", () => {
  for (const t of [
    "send_email",
    "draft_email",
    "book_appointment",
    "cancel_appointment",
    "call_phone",
    "notion_create_page",
    "mcp_call",
    "payment",
  ])
    expect(isRead(t)).toBe(false);
});
test("autonomous research only bypasses approval for public web lookups", () => {
  expect(shouldAutoRunRead("web_search", false, true)).toBe(true);
  expect(shouldAutoRunRead("web_search", false, false)).toBe(true);
  expect(shouldAutoRunRead("read_url", false, true)).toBe(true);
  expect(shouldAutoRunRead("gmail_read_recent", false, true)).toBe(false);
  expect(shouldAutoRunRead("gmail_read_recent", true, false)).toBe(true);
  expect(shouldAutoRunRead("notion_create_page", true, true)).toBe(false);
});
test("Kelly can't propose sending email, calls or payments", () => {
  const kelly = AGENTS.find((a) => a.name === "Kelly")!;
  for (const t of ["send_email", "call_phone", "payment"])
    expect(kelly.actions as string[]).not.toContain(t);
});
test("every agent action exists in the catalog", () => {
  for (const a of AGENTS) for (const t of a.actions) expect(ACTIONS).toHaveProperty(t);
});
test("MCP server selection requires an exact name or exactly one registered server", () => {
  const servers = [
    { name: "Linear", url: "https://linear.example/mcp" },
    { name: "Notion", url: "https://notion.example/mcp" },
  ];
  expect(resolveMcpServer(servers, "linear")?.name).toBe("Linear");
  expect(resolveMcpServer(servers, "missing")).toBeUndefined();
  expect(resolveMcpServer([], undefined)).toBeUndefined();
  expect(resolveMcpServer([servers[0]!], undefined)?.name).toBe("Linear");
  expect(resolveMcpServer(servers, undefined)).toBeUndefined();
});

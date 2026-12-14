// Catalog of every action an agent can propose.
// Public web lookups always run without approval; private reads use Auto-read.
// In autonomous mode, low-risk workspace writes and final Notion deliverables also run unattended;
// anything that sends, spends, books, calls, deletes or runs external tools waits for approval.
// where "server" = runs through a connected service; "local" = runs in this browser.
export interface ActionSpec {
  kind: "read" | "write";
  where: "server" | "local";
  params: string;
  label: string;
}

export const ACTIONS = {
  web_search: { kind: "read", where: "server", params: '{"query":"..."}', label: "Search the web" },
  read_url: {
    kind: "read",
    where: "server",
    params: '{"url":"https://..."}',
    label: "Read a web page",
  },
  gmail_search: {
    kind: "read",
    where: "server",
    params:
      '{"query":"Gmail search query, e.g. from:person@example.com subject:invoice; default: in:inbox newer_than:2d"}',
    label: "Check inbox",
  },
  gmail_read: {
    kind: "read",
    where: "server",
    params: '{"id":"actual message ID returned by gmail_search"}',
    label: "Open an email",
  },
  gmail_read_recent: {
    kind: "read",
    where: "server",
    params: '{"query":"Gmail search query (optional)","maxResults":3}',
    label: "Read recent emails",
  },
  calendar_list: {
    kind: "read",
    where: "server",
    params: '{"from":"ISO date (optional)","to":"ISO date (optional)"}',
    label: "Check calendar",
  },
  calls_list: { kind: "read", where: "server", params: "{}", label: "Recent calls & voicemails" },
  notion_search: {
    kind: "read",
    where: "server",
    params: '{"query":"..."}',
    label: "Search Notion",
  },
  notion_read: {
    kind: "read",
    where: "server",
    params: '{"id":"page id"}',
    label: "Read a Notion page",
  },
  github_pr: {
    kind: "read",
    where: "server",
    params: '{"url":"https://github.com/owner/repo/pull/123"}',
    label: "Read a pull request",
  },
  mcp_list_tools: {
    kind: "read",
    where: "server",
    params: '{"server":"name of an MCP server from settings"}',
    label: "List MCP tools",
  },
  send_email: {
    kind: "write",
    where: "server",
    params: '{"to":"...","subject":"...","body":"..."}',
    label: "Send email",
  },
  draft_email: {
    kind: "write",
    where: "server",
    params: '{"to":"...","subject":"...","body":"..."}',
    label: "Save Gmail draft",
  },
  book_appointment: {
    kind: "write",
    where: "server",
    params: '{"title":"...","start":"ISO datetime","minutes":60,"location":"...","notes":"..."}',
    label: "Book on calendar",
  },
  cancel_appointment: {
    kind: "write",
    where: "server",
    params: '{"eventId":"id from calendar_list"}',
    label: "Cancel event",
  },
  call_phone: {
    kind: "write",
    where: "server",
    params: '{"phone":"+15551234567","script":"exactly what to say"}',
    label: "Place a phone call",
  },
  notion_create_page: {
    kind: "write",
    where: "server",
    params:
      '{"parentId":"optional page id (uses default if omitted)","title":"...","body":"text","images":[{"url":"public HTTPS image URL","caption":"...","sourceUrl":"original page URL"}]}',
    label: "Create Notion page",
  },
  mcp_call: {
    kind: "write",
    where: "server",
    params: '{"server":"name","tool":"tool name","arguments":{}}',
    label: "Run an MCP tool",
  },
  open_url: { kind: "write", where: "local", params: '{"url":"..."}', label: "Open a link" },
  open_in_vscode: {
    kind: "write",
    where: "local",
    params: '{"path":"/abs/path/file.ts","line":10}',
    label: "Open in VS Code",
  },
  create_reminder: {
    kind: "write",
    where: "local",
    params: '{"when":"ISO 8601 date/time with timezone"}',
    label: "Add calendar deadline or reminder",
  },
  save_note: {
    kind: "write",
    where: "local",
    params: '{"title":"...","body":"markdown"}',
    label: "Save to workspace",
  },
  read_document: {
    kind: "read",
    where: "local",
    params: '{"id":"document id","part":2}',
    label: "Read an uploaded document",
  },
  payment: {
    kind: "write",
    where: "local",
    params: '{"amount":"...","to":"..."}',
    label: "Payment",
  },
} satisfies Record<string, ActionSpec>;

export type ActionType = keyof typeof ACTIONS;
export const spec = (t: string): ActionSpec | undefined =>
  (ACTIONS as Record<string, ActionSpec>)[t];
export const isRead = (t: string) => spec(t)?.kind === "read";
export const isAutonomousResearchRead = (t: string) => t === "web_search" || t === "read_url";
export const shouldAutoRunRead = (type: string, autoRead: boolean, _autonomousResearch?: boolean) =>
  isRead(type) && (autoRead || isAutonomousResearchRead(type));
// Writes that stay in the user's own workspace and send, spend, book or delete nothing.
export const LOW_RISK_WRITES: readonly string[] = ["save_note", "create_reminder", "draft_email"];
export const isLowRiskWrite = (t: string) => LOW_RISK_WRITES.includes(t);
export const docsFor = (types: ActionType[]) =>
  types
    .map(
      (t) =>
        `- ${t} (${ACTIONS[t].kind === "read" ? "lookup, runs right away" : isLowRiskWrite(t) ? "workspace only, runs right away in autonomous mode" : "NEEDS APPROVAL"}): params ${ACTIONS[t].params}`,
    )
    .join("\n");

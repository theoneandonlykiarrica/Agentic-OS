// Runs actions. Server actions go through connected services (passcode-protected);
// local actions run in the browser. Called only for approved actions or read-only lookups.
import { spec } from "./actions";
import { runTool } from "./integrations.functions";
import type { Approval } from "./store";
import { getState, setState, uid } from "./store";
import type { McpServer } from "./store";

const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : JSON.stringify(v));
const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message.trim() || `The server action failed (${error.name}).`
    : typeof error === "string" && error.trim()
      ? error
      : "The server action failed without an error message.";

export function resolveMcpServer(servers: McpServer[], name: unknown): McpServer | undefined {
  const requested = s(name).trim();
  if (requested) {
    return servers.find((server) => server.name.toLowerCase() === requested.toLowerCase());
  }
  return servers.length === 1 ? servers[0] : undefined;
}

export async function execute(
  a: Pick<Approval, "agent" | "type" | "summary" | "params">,
): Promise<{ ok: boolean; result: string }> {
  const p = { ...a.params };
  const sp = spec(a.type);
  if (!sp) return { ok: false, result: "Unknown action." };
  if (sp.where === "server") {
    const st = getState();
    if (a.type.startsWith("mcp_")) {
      const srv = resolveMcpServer(st.mcpServers, p["server"]);
      if (!srv)
        return {
          ok: false,
          result: s(p["server"])
            ? `MCP server "${s(p["server"])}" is not registered. Select a server in Settings.`
            : "Specify an MCP server name or register exactly one server in Settings.",
        };
      p["serverUrl"] = srv.url;
      if (srv.token) p["token"] = srv.token;
    }
    try {
      return await runTool({ data: { passcode: st.settings.passcode, type: a.type, params: p } });
    } catch (e) {
      return { ok: false, result: errorMessage(e) };
    }
  }
  if (a.type === "read_document") {
    const { readDocPart } = await import("./docs");
    const r = await readDocPart(s(p["id"]), Number(p["part"] ?? 1));
    if (!r) return { ok: false, result: "That document isn't in your library anymore." };
    return { ok: true, result: `Part ${r.part} of ${r.parts}:\n${r.text}` };
  }
  return { ok: true, result: local(a.type, p, a) };
}

function local(type: string, p: Record<string, unknown>, a: Pick<Approval, "agent" | "summary">) {
  switch (type) {
    case "open_url":
      window.open(s(p["url"]), "_blank", "noopener");
      return "Opened.";
    case "open_in_vscode":
      window.open(`vscode://file/${s(p["path"])}${p["line"] ? ":" + s(p["line"]) : ""}`);
      return "Opened in VS Code (read-only review — no changes were made).";
    case "create_reminder": {
      const due = p["when"] ? Date.parse(s(p["when"])) : NaN;
      setState((st) => ({
        ...st,
        tasks: [
          {
            id: uid(),
            title: a.summary,
            agent: a.agent,
            done: false,
            status: "queued",
            executionEnabled: false,
            at: Date.now(),
            ...(isNaN(due) ? {} : { due }),
          },
          ...st.tasks,
        ],
      }));
      return "Added to your tasks" + (isNaN(due) ? "." : ` for ${new Date(due).toLocaleString()}.`);
    }
    case "save_note":
      setState((st) => ({
        ...st,
        notes: [
          {
            id: uid(),
            agent: a.agent,
            title: s(p["title"]) || a.summary,
            body: s(p["body"]),
            at: Date.now(),
          },
          ...st.notes,
        ],
      }));
      return "Saved to workspace.";
    case "payment":
      return "Payments aren't connected — nothing was charged.";
    default:
      return "No executor for this action.";
  }
}

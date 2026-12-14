import { createServerFn } from "@tanstack/react-start";
import type { McpDraftInput } from "./mcp-draft";

export const draftMcpPlan = createServerFn({ method: "POST" })
  .inputValidator((d: McpDraftInput & { passcode: string }) => {
    if (!d?.name?.trim() || !d.docs?.trim())
      throw new Error("Add a service name and its documentation.");
    if (d.language !== "typescript" && d.language !== "python") throw new Error("Bad language");
    return { ...d, goal: String(d.goal ?? "").slice(0, 4000), docs: d.docs.slice(0, 60000) };
  })
  .handler(async ({ data }) => {
    const { requireOwner } = await import("@/server/providers");
    try {
      requireOwner(data.passcode);
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
    const { draftMcp } = await import("@/server/mcp-architect");
    return draftMcp(data);
  });

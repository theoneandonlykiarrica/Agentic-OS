// Browser → server bridge for connected tools. Every call carries the owner passcode.
import { createServerFn } from "@tanstack/react-start";

const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message.trim() || `The connected service failed (${error.name}).`
    : typeof error === "string" && error.trim()
      ? error
      : "The connected service failed without an error message.";

export const runTool = createServerFn({ method: "POST" })
  .inputValidator((d: { passcode: string; type: string; params: Record<string, unknown> }) => {
    if (typeof d?.type !== "string" || typeof d.params !== "object") throw new Error("Bad request");
    return d;
  })
  .handler(async ({ data }) => {
    const { requireOwner, requiresOwnerPasscode } = await import("@/server/providers");
    const { TOOLS } = await import("@/server/tools");
    if (requiresOwnerPasscode(data.type)) requireOwner(data.passcode);
    const fn = TOOLS[data.type];
    if (!fn) throw new Error(`Unknown tool ${data.type}`);
    try {
      return { ok: true as const, result: await fn(data.params) };
    } catch (e) {
      return { ok: false as const, result: errorMessage(e) };
    }
  });

export const integrationStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { status } = await import("@/server/tools");
  return status();
});

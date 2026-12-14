import { describe, expect, it } from "vitest";
import { isSensitiveCodePath } from "@/lib/os/code-folder";

describe("code folder safety", () => {
  it("excludes secret and generated paths", () => {
    expect(isSensitiveCodePath(".env")).toBe(true);
    expect(isSensitiveCodePath(".env.production")).toBe(true);
    expect(isSensitiveCodePath("server.pem")).toBe(true);
    expect(isSensitiveCodePath("private.key")).toBe(true);
    expect(isSensitiveCodePath("node_modules")).toBe(true);
  });

  it("allows normal source files", () => {
    expect(isSensitiveCodePath("src")).toBe(false);
    expect(isSensitiveCodePath("README.md")).toBe(false);
    expect(isSensitiveCodePath("server.ts")).toBe(false);
  });
});

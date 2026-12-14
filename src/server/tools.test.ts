import { describe, expect, it } from "vitest";
import { buildNotionPageChildren, htmlToText, isPrivateUrl } from "./tools";
import { requiresOwnerPasscode } from "./providers";

describe("tool authorization", () => {
  it("does not require the owner passcode for public web and repository reads", () => {
    expect(requiresOwnerPasscode("web_search")).toBe(false);
    expect(requiresOwnerPasscode("read_url")).toBe(false);
    expect(requiresOwnerPasscode("github_pr")).toBe(false);
  });

  it("requires the owner passcode for connected and outward-facing tools", () => {
    expect(requiresOwnerPasscode("gmail_read")).toBe(true);
    expect(requiresOwnerPasscode("send_email")).toBe(true);
    expect(requiresOwnerPasscode("notion_create_page")).toBe(true);
  });
});

describe("SearXNG page fallback", () => {
  it("extracts readable text from HTML", () => {
    expect(
      htmlToText(
        "<html><style>.x{}</style><body><h1>Hello</h1><script>bad()</script></body></html>",
      ),
    ).toBe("Hello");
  });

  it("blocks local and private URL targets", () => {
    expect(isPrivateUrl(new URL("http://localhost/page"))).toBe(true);
    expect(isPrivateUrl(new URL("http://192.168.1.10/page"))).toBe(true);
    expect(isPrivateUrl(new URL("https://example.com/page"))).toBe(false);
  });
});

describe("Notion vision board blocks", () => {
  it("creates image blocks with captions and linked source pages", () => {
    const blocks = buildNotionPageChildren("A calm, natural palette.", [
      {
        url: "https://images.example/room.jpg",
        caption: "Warm natural light",
        sourceUrl: "https://www.pinterest.com/pin/123",
      },
    ]);

    expect(blocks).toHaveLength(2);
    expect(blocks[1]).toMatchObject({
      type: "image",
      image: {
        type: "external",
        external: { url: "https://images.example/room.jpg" },
        caption: [
          { type: "text", text: { content: "Warm natural light" } },
          { type: "text", text: { content: " " } },
          {
            type: "text",
            text: { content: "Source", link: { url: "https://www.pinterest.com/pin/123" } },
          },
        ],
      },
    });
  });

  it("rejects non-HTTPS images and private source URLs", () => {
    expect(() => buildNotionPageChildren("", [{ url: "http://images.example/room.jpg" }])).toThrow(
      "public HTTPS URL",
    );
    expect(() =>
      buildNotionPageChildren("", [
        { url: "https://images.example/room.jpg", sourceUrl: "http://localhost/source" },
      ]),
    ).toThrow("public HTTP(S) URL");
  });

  it("limits image count to keep page creation within Notion's block limit", () => {
    const images = Array.from({ length: 41 }, () => ({ url: "https://images.example/room.jpg" }));
    expect(() => buildNotionPageChildren("", images)).toThrow("at most 40 images");
  });
});

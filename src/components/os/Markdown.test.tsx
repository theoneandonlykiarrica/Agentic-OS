import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { isSafeExternalUrl, linkifyPlainUrls, Markdown } from "./Markdown";

describe("Markdown links and embeds", () => {
  it("recognizes only external HTTP(S) and mail links", () => {
    expect(isSafeExternalUrl("https://example.com/page")).toBe(true);
    expect(isSafeExternalUrl("http://example.com/page")).toBe(true);
    expect(isSafeExternalUrl("mailto:test@example.com")).toBe(true);
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false);
  });

  it("turns plain URLs into Markdown links", () => {
    expect(linkifyPlainUrls("See https://example.com/page now")).toBe(
      "See <https://example.com/page> now",
    );
  });

  it("renders Markdown links safely and opens them in a new tab", () => {
    render(<Markdown>{"[Example](https://example.com/page)"}</Markdown>);
    const link = screen.getByRole("link", { name: "Example" });
    expect(link).toHaveAttribute("href", "https://example.com/page");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("renders images with lazy loading and a clickable source", () => {
    render(<Markdown>{"![Room](https://example.com/room.jpg)"}</Markdown>);
    const image = screen.getByRole("img", { name: "Room" });
    expect(image).toHaveAttribute("src", "https://example.com/room.jpg");
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image.closest("a")).toHaveAttribute("href", "https://example.com/room.jpg");
  });

  it("does not render unsafe image sources", () => {
    render(<Markdown>{"![Bad](javascript:alert(1))"}</Markdown>);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});

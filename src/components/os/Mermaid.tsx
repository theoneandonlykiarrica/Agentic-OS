import { useEffect, useId, useState } from "react";

// Renders a ```mermaid block as a diagram. Mermaid is browser-only, so it is
// imported after hydration. Invalid or half-streamed diagrams are checked with
// parse() first and never rendered, so mermaid can't drop error graphics on the page.
export function Mermaid({ code }: { code: string }) {
  const id = "m" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      void import("mermaid").then(async ({ default: m }) => {
        m.initialize({
          startOnLoad: false,
          theme: "neutral",
          securityLevel: "strict",
          suppressErrorRendering: true,
        });
        try {
          const ok = await m.parse(code, { suppressErrors: true });
          if (!ok || !live) return;
          const r = await m.render(id, code);
          if (live) setSvg(r.svg);
        } catch {
          /* keep showing the source */
        } finally {
          document.getElementById("d" + id)?.remove();
          document.getElementById(id)?.remove();
        }
      });
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [code, id]);
  if (!svg) return <pre className="text-xs whitespace-pre-wrap">{code}</pre>;
  return (
    <div
      className="overflow-x-auto rounded-xl bg-card p-2 [&_svg]:mx-auto [&_svg]:max-w-full"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

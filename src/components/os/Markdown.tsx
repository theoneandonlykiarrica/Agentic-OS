import ReactMarkdown from "react-markdown";
import type { AnchorHTMLAttributes, ImgHTMLAttributes, ReactNode } from "react";
import { Children, isValidElement } from "react";
import { Mermaid } from "./Mermaid";

const SAFE_URL = /^(https?:|mailto:)/i;

export function isSafeExternalUrl(url: string | undefined) {
  return !!url && SAFE_URL.test(url);
}

export function linkifyPlainUrls(markdown: string) {
  return markdown.replace(/(^|[\s([{"'])((?:https?:\/\/|www\.)[^\s<]+)/gi, (match, prefix, url) => {
    const punctuation = url.match(/[),.!?;:\]}]+$/)?.[0] ?? "";
    const cleanUrl = punctuation ? url.slice(0, -punctuation.length) : url;
    const href = cleanUrl.startsWith("www.") ? `https://${cleanUrl}` : cleanUrl;
    if (!isSafeExternalUrl(href)) return match;
    return `${prefix}<${href}>${punctuation}`;
  });
}

// Markdown with ```mermaid blocks drawn as diagrams.
export function Markdown({ children }: { children: string }) {
  return (
    <ReactMarkdown
      components={{
        code({ className, children: c, ...rest }) {
          if (/language-mermaid/.test(className ?? "")) return <Mermaid code={String(c).trim()} />;
          return (
            <code className={className} {...rest}>
              {c}
            </code>
          );
        },
        a({
          children: c,
          href,
          ...rest
        }: AnchorHTMLAttributes<HTMLAnchorElement> & { children?: ReactNode }) {
          if (!isSafeExternalUrl(href))
            return (
              <span className="text-muted-foreground" {...rest}>
                {c}
              </span>
            );
          return (
            <a
              {...rest}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-primary underline underline-offset-4"
            >
              {c}
            </a>
          );
        },
        img({ src, alt, title, ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
          if (!isSafeExternalUrl(src) || !/^https?:\/\//i.test(src ?? "")) {
            return <span className="text-xs text-muted-foreground">[Image unavailable]</span>;
          }
          return (
            <img
              {...rest}
              src={src}
              alt={alt ?? ""}
              title={title}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="max-h-96 max-w-full rounded-xl border border-border object-contain"
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          );
        },
        p({ children: c }) {
          const linked = Children.map(c, (child) => {
            if (!isValidElement<{ src?: string }>(child) || !child.props.src) return child;
            const src = child.props.src;
            if (!/^https?:\/\//i.test(src)) return child;
            return (
              <a
                href={src}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block max-w-full"
              >
                {child}
              </a>
            );
          });
          return <p className="my-2">{linked}</p>;
        },
      }}
    >
      {linkifyPlainUrls(children)}
    </ReactMarkdown>
  );
}

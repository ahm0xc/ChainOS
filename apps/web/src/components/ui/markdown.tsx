import type { UrlTransform } from "@tanstack/markdown";
import { Markdown as MarkdownRenderer } from "@tanstack/markdown/react";
import type { MarkdownComponentProps } from "@tanstack/markdown/react";
import { cn } from "cn";

function allowedHref(href: string | undefined) {
  if (!href) return null;
  try {
    const url = new URL(href);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:") {
      return href;
    }
  } catch {
    return null;
  }
  return null;
}

const urlTransform: UrlTransform = (url) => allowedHref(url);

const components = {
  a: ({ href, children }: MarkdownComponentProps<"a">) => {
    const safe = allowedHref(href);
    if (!safe) return <span>{children}</span>;
    return (
      <a
        href={safe}
        rel="nofollow noopener noreferrer"
        target="_blank"
        className="text-brand-strong underline-offset-4 hover:underline"
      >
        {children}
      </a>
    );
  },
  img: ({ src, alt }: MarkdownComponentProps<"img">) => {
    const label = alt?.trim() || "Image";
    const safe = typeof src === "string" ? allowedHref(src) : null;
    if (!safe) return <span className="text-fg-tertiary">{label}</span>;
    return (
      <a
        href={safe}
        rel="nofollow noopener noreferrer"
        target="_blank"
        className="text-brand-strong underline-offset-4 hover:underline"
      >
        {label}
      </a>
    );
  },
  h1: ({ children }: MarkdownComponentProps<"h1">) => (
    <h1 className="text-fg-primary mt-4 text-[16px]/6 font-medium tracking-[-0.015em] first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }: MarkdownComponentProps<"h2">) => (
    <h2 className="text-fg-primary mt-4 text-[14px]/5 font-medium tracking-[-0.01em] first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }: MarkdownComponentProps<"h3">) => (
    <h3 className="text-fg-primary mt-3 text-[13px]/5 font-medium tracking-[-0.01em] first:mt-0">
      {children}
    </h3>
  ),
  p: ({ children }: MarkdownComponentProps<"p">) => <p className="mt-2 first:mt-0">{children}</p>,
  ul: ({ children }: MarkdownComponentProps<"ul">) => (
    <ul className="mt-2 list-disc space-y-1 pl-5 first:mt-0">{children}</ul>
  ),
  ol: ({ children, start }: MarkdownComponentProps<"ol">) => (
    <ol start={start} className="mt-2 list-decimal space-y-1 pl-5 first:mt-0">
      {children}
    </ol>
  ),
  li: ({ children }: MarkdownComponentProps<"li">) => <li className="pl-0.5">{children}</li>,
  blockquote: ({ children }: MarkdownComponentProps<"blockquote">) => (
    <blockquote className="border-edge-strong text-fg-tertiary mt-2 border-l-[0.5px] pl-3 first:mt-0">
      {children}
    </blockquote>
  ),
  code: ({ children, className }: MarkdownComponentProps<"code">) => {
    const block = Boolean(className);
    if (block) {
      return <code className="font-mono text-[12px]/5">{children}</code>;
    }
    return (
      <code className="bg-surface-well text-fg-primary rounded-[4px] px-1 py-px font-mono text-[12px]/5">
        {children}
      </code>
    );
  },
  pre: ({ children }: MarkdownComponentProps<"pre">) => (
    <pre className="border-edge-card bg-surface-well mt-2 overflow-x-auto rounded-[7px] border-[0.5px] p-2.5 font-mono text-[12px]/5 first:mt-0">
      {children}
    </pre>
  ),
  hr: () => <hr className="border-edge mt-3 border-t-[0.5px] first:mt-0" />,
  strong: ({ children }: MarkdownComponentProps<"strong">) => (
    <strong className="text-fg-primary font-medium">{children}</strong>
  ),
  table: ({ children }: MarkdownComponentProps<"table">) => (
    <div className="mt-2 overflow-x-auto first:mt-0">
      <table className="w-full text-left text-[13px]/5">{children}</table>
    </div>
  ),
  th: ({ children, style }: MarkdownComponentProps<"th">) => (
    <th
      style={style}
      className="border-edge-row text-fg-tertiary border-b-[0.5px] px-2 py-1.5 font-medium"
    >
      {children}
    </th>
  ),
  td: ({ children, style }: MarkdownComponentProps<"td">) => (
    <td style={style} className="border-edge-row border-b-[0.5px] px-2 py-1.5">
      {children}
    </td>
  ),
};

export function Markdown({ children, className }: { children: string; className?: string }) {
  if (!children.trim()) return null;
  return (
    <div
      className={cn(
        "text-fg-secondary text-[13px]/5 tracking-[-0.005em] [&_a]:break-words",
        className,
      )}
    >
      <MarkdownRenderer
        urlTransform={urlTransform}
        frontmatter={false}
        headingIds={false}
        components={components}
      >
        {children}
      </MarkdownRenderer>
    </div>
  );
}

export function CodeBlock({ html }: { html?: unknown }) {
  return typeof html === "string" ? <div dangerouslySetInnerHTML={{ __html: html }} /> : null;
}

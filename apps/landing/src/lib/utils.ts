export const docsUrl = import.meta.env.VITE_DOCS_URL ?? "https://docs.chainos.run";

export function docsHref(path: string) {
  return `${docsUrl}/docs${path}`;
}

export function newTabProps(href: string) {
  return href.startsWith(docsUrl) ? { target: "_blank", rel: "noopener noreferrer" } : {};
}

import { env } from "../env.ts";

export const docsUrl = env.VITE_DOCS_URL;

export function docsHref(path: string) {
  return `${docsUrl}${path}`;
}

export function newTabProps(href: string) {
  return href.startsWith(docsUrl) ? { target: "_blank", rel: "noopener noreferrer" } : {};
}

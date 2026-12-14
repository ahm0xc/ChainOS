import { usePageMeta } from "../utils/seo.ts";

export default function NotFound(): string {
  usePageMeta("404");
  return `<div class="columns"><div class="main-column"><main lang="en" dir="ltr"><div class="panel"><div class="hero"><div class="hero-stack"><div class="hero-copy"><h1 id="_top">404</h1><div class="tagline">Page not found. Check the URL or try using the search bar.</div></div></div></div></div></main></div></div>`;
}

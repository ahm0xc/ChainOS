## Development

The docs are a [Hamur](https://hamur.dev) app on the html adapter, served under `/docs/`.

- `bun run dev` starts the dev server, `bun run build` writes the prerendered site (`.output/public`, or `.vercel/output` on Vercel), `bun run preview` serves it, `bun run check-types` runs `hamur typecheck`.
- Pages are Markdown in `content/<section>/`. Link to another page by its path without `/docs` (`/general/workflows/editor/`); the base is added.
- Callouts are `::note`, `::caution` and `::danger` blocks, tabs are `::tabs` with `:::tab{label="..."}` inside, and a fence takes `title="file.ts"` for its label.
- The sidebar is `lib/sidebar.ts`. A new page needs its slug there; the build fails when a slug has no file or no title.
- Code blocks are rendered at build time by expressive-code (`lib/code-blocks.ts`); straight quotes become curly ones (`lib/smart-quotes.ts`).
- Look: `app/styles/base.css` (base rules, layered), `app/styles/theme.css` (tokens and content), `app/styles/layout.css` (shell, header, sidebar, table of contents). Every token has a light and a dark value.
- Every page also answers without `/docs` on Vercel: the `build:done` hook in `hamur.config.ts` adds a rewrite to `.vercel/output/config.json` (`lib/vercel-root.ts`). `/`, `/general/`, `/cloud/` and `/self-hosted/` are meta-refresh pages in `public/`. The dev server has no such rewrite, so `server/root-redirect.ts` redirects paths outside `/docs` there; static builds drop it.
- Pages ship no client build (`app.scripts: false`): no hydration, and a link is a document load. `app.speculationRules` prefetches the next page on hover, and `@view-transition` in `app/styles/base.css` crossfades between pages. `hamur dev` keeps the client (`$development` in `hamur.config.ts`), because its dev server links CSS only through the client entry; check script-free behaviour with `bun run build && bun run preview`.
- Browser code (theme, menu, tabs, copy button) is `lib/browser/docs.ts`, a plain script with no Hamur imports. `lib/browser-script.ts` bundles it when the config loads and it is inlined in every page's head, so it runs before paint and must wait for `DOMContentLoaded` to touch the body. Do not add `app/plugins` or islands: they need the client build.

## Documentation

Consult these pages before working on related tasks:

- [Routing and layouts](https://hamur.dev/routing)
- [Content collections](https://hamur.dev/content)
- [Markdown](https://hamur.dev/markdown)
- [Styling](https://hamur.dev/styling)
- [SEO and head](https://hamur.dev/seo)
- [Deploy](https://hamur.dev/deploy)

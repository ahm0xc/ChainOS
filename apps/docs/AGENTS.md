## Development

The docs are a [Hamur](https://hamur.dev) app on the html adapter, served under `/docs/`.

- `bun run dev` starts the dev server, `bun run build` writes the prerendered site (`.output/public`, or `.vercel/output` on Vercel), `bun run preview` serves it, `bun run check-types` runs `hamur typecheck`.
- Pages are Markdown in `content/<section>/`. Link to another page by its path without `/docs` (`/general/workflows/editor/`); the base is added.
- Callouts are `::note`, `::caution` and `::danger` blocks, tabs are `::tabs` with `:::tab{label="..."}` inside, and a fence takes `title="file.ts"` for its label.
- The sidebar is `lib/sidebar.ts`. A new page needs its slug there; the build fails when a slug has no file or no title.
- Code blocks are rendered at build time by expressive-code (`lib/code-blocks.ts`); straight quotes become curly ones (`lib/smart-quotes.ts`).
- Look: `app/styles/base.css` (base rules, layered), `app/styles/theme.css` (tokens and content), `app/styles/layout.css` (shell, header, sidebar, table of contents). Every token has a light and a dark value.
- Every page also answers without `/docs` on Vercel: the `build:done` hook in `hamur.config.ts` adds a rewrite and the 404 page route to `.vercel/output/config.json` (`lib/vercel-root.ts`). `/`, `/general/`, `/cloud/` and `/self-hosted/` are meta-refresh pages in `public/`. The dev server has no such rewrite, so `server/root-redirect.ts` redirects paths outside `/docs` there; static builds drop it.
- Browser code (theme toggle, menu, tabs, copy button) is `app/plugins/docs.client.ts`.

## Documentation

Consult these pages before working on related tasks:

- [Routing and layouts](https://hamur.dev/routing)
- [Content collections](https://hamur.dev/content)
- [Markdown](https://hamur.dev/markdown)
- [Styling](https://hamur.dev/styling)
- [SEO and head](https://hamur.dev/seo)
- [Deploy](https://hamur.dev/deploy)

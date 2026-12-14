# ChainOS landing

A one-page site built with [Hamur](https://github.com/productdevbook/hamur) (React, Tailwind 4), prerendered at build.

- `app/pages/index.tsx` is the page, `app/layouts/default.tsx` the nav and footer, `app/index.css` the Tailwind entry.
- The page is an island page (`meta.hydrate: "islands"`): the markup is rendered on the server only, and the interactive parts (nav scroll state, in-view reveals, copy buttons, segmented controls, demos) are html islands in `app/islands/html/`, so the browser loads no React. `hamur dev` does not hydrate island pages; try the interactions with `bun run build && bun run preview`.
- `hamur.config.ts` holds the head (title, meta, Open Graph, fonts), the React Compiler flag and the route rules:
  `/install.sh` redirects (302) to the latest release's `install.sh`, and `/docs` and `/docs/**` are proxied to `DOCS_URL`.
- `DOCS_URL` (default `https://docs.chainos.run`) is declared in `app/env.ts` as a static entry, so the build reads it and writes the proxy into the platform's routes; set it at build time.
- `public/` is served as it is.

```sh
bun run dev          # hamur dev
bun run build        # hamur build; on Vercel the build detects the preset and writes .vercel/output
bun run check-types
```

On Vercel set the framework preset to "Other"; the proxy is a route of `config.json` that the Vercel CDN answers; the `/install.sh` redirect runs in the Hamur function.

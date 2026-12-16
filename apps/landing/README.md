# ChainOS landing

The landing site and changelog, built with [Hamur](https://github.com/productdevbook/hamur) (React, Tailwind 4) and prerendered at build.

- `app/pages/index.tsx` is the home page, `app/pages/changelog.tsx` the changelog (its entries are in `app/changelog.ts`), `app/pages/_not-found.tsx` the 404 page, `app/layouts/default.tsx` the nav and footer, `app/index.css` the Tailwind entry.
- Every page is an island page (`app.hydrate: "islands"`): the markup is rendered on the server only, and the interactive parts (nav scroll state and mobile menu, in-view reveals, copy buttons, segmented controls, demos, Umami pageviews) are html islands in `app/islands/html/`, so the browser loads no React.
- `hamur.config.ts` holds the head (title, meta, Open Graph, fonts), the React Compiler flag and the route rules: `/` and `/changelog` are prerendered, and `/install.sh` redirects (302) to the latest release's `install.sh`.
- `app/env.ts` declares static entries, read at build time, so set them when you build: `DOCS_URL` (default `https://docs.chainos.run`), the origin the docs links point to, and `UMAMI_WEBSITE_ID` and `UMAMI_SCRIPT_URL`; pageviews are sent only when `UMAMI_WEBSITE_ID` is set.
- `public/` is served as it is.

```sh
bun run dev          # hamur dev
bun run build        # hamur build; on Vercel the build detects the preset and writes .vercel/output
bun run check-types
```

On Vercel set the framework preset to "Other"; the `/install.sh` redirect runs in the Hamur function.

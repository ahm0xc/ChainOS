# ChainOS docs

The documentation at `chainos.run/docs`, built with [Hamur](https://hamur.dev) and `@hamur/content`. Every page is prerendered under `/docs/`.

```sh
bun install
bun run dev      # the site is under /docs/
bun run build    # .output/public, or .vercel/output when VERCEL is set
```

On Vercel the build writes the Build Output API directly. As before, every page also answers without the `/docs` prefix: `lib/vercel-root.ts` adds that rewrite, and the route that answers a missing page with `404.html`, to `.vercel/output/config.json`. The section redirects are the meta-refresh pages in `public/`. See [AGENTS.md](AGENTS.md) for where things are.

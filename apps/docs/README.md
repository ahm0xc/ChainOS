# ChainOS docs

The documentation at `chainos.run/docs`, built with [Hamur](https://hamur.dev) and `@hamur/content`. Every page is prerendered under `/docs/`.

```sh
bun install
bun run dev      # the site is under /docs/
bun run build    # .output/public, or .vercel/output when VERCEL is set
```

On Vercel the build writes the Build Output API directly, with the `/docs` redirects in `.vercel/output/config.json`. See [AGENTS.md](AGENTS.md) for where things are.

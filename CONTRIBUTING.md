# Contributing to ChainOS

Thanks for helping out. This guide covers how to set up the repo, the rules the code follows, and how to get a change merged.

## Ways to help

- **Report a bug.** Open an issue with the steps to reproduce it, what you expected, what happened, your ChainOS version, and how you run it (Docker, the Linux installer, or from source).
- **Suggest a feature or a plugin.** Open an issue first and describe the use case. For anything bigger than a small fix, agree on the approach in the issue before you write code, so your work isn't wasted.
- **Improve the docs.** The docs site lives in `apps/docs`. Fixes to wording and examples are always welcome.
- **Send a pull request.** See [Pull requests](#pull-requests) below.

Security issues should not be reported in a public issue. Contact the maintainer privately through GitHub instead.

## Repository layout

ChainOS is a Bun monorepo run with Turborepo.

| Path              | What it is                                                                 |
| ----------------- | -------------------------------------------------------------------------- |
| `apps/web`        | The app: TanStack Start, React, Drizzle ORM on SQLite or a libSQL server   |
| `apps/docs`       | The documentation site, built with Astro Starlight                         |
| `apps/landing`    | The marketing site, built with Vite and React                              |
| `packages/engine` | The workflow engine: graph execution, expressions, the HTTP layer, plugins |
| `packages/math`   | Shared math helpers                                                        |
| `self-host`       | The Linux installer and self-hosting files                                 |
| `.github`         | The CI, release and CLA workflows                                          |

## Setting up

You need [Bun](https://bun.sh) 1.5 or newer and Node.js 24 or newer.

```sh
git clone https://github.com/ahm0xc/ChainOS.git
cd ChainOS
bun install
cp .env.example apps/web/.env.local
```

Open `apps/web/.env.local` and set `BETTER_AUTH_SECRET` to a random string of at least 32 characters, for example the output of `openssl rand -base64 32`. Leave `DATABASE_URL` empty to use a local SQLite file at `apps/web/local.db`.

Create the local database, then start the app:

```sh
cd apps/web
bun run db:migrate
cd ../..
bun run dev
```

The app runs at `http://localhost:5690`. Create the first account from the sign-up page. `bun run dev` starts every app at once; to run only one, use `bun run dev --filter=web` (or `docs`, `landing`).

`bun install` also installs the git hooks through Lefthook. Before every push they check formatting, lint and types.

## Scripts

Run these from the repository root:

| Command               | What it does                          |
| --------------------- | ------------------------------------- |
| `bun run dev`         | Starts the apps in development mode   |
| `bun run build`       | Builds every app and package          |
| `bun run test`        | Runs the tests                        |
| `bun run check-types` | Type checks every app and package     |
| `bun run lint`        | Lints with oxlint (`lint:fix` to fix) |
| `bun run fmt:check`   | Checks formatting with oxfmt          |
| `bun run fmt`         | Formats the code                      |

Before you open a pull request, make sure `bun run check-types`, `bun run lint`, `bun run fmt:check` and `bun run test` all pass. If `fmt:check` fails, run `bun run fmt`.

## Code style

- Write code that explains itself and leave out comments. Add one only when the code does something non-obvious and the next developer needs to know what and why.
- Use functions, not classes.
- Name files in kebab-case, for example `plugin-logo.tsx`.
- In React, prefer refs over state where a value doesn't need to cause a render.
- Follow the patterns already used in the surrounding code before you introduce a new abstraction.
- Keep each change focused. Leave unrelated refactors for a separate pull request.

## UI and the design system

The app has one design system. Please follow it rather than inventing a new look for a screen.

- Read `apps/web/src/globals.css` for the tokens, and the design system page at `/design-system` (`apps/web/src/routes/(public)/design-system.tsx`) for how components are meant to be used.
- Build screens from the components in `apps/web/src/components/ui`. If one is missing, add it there in the same style as its neighbours, and add a showcase for it in `apps/web/src/components/design-system`.
- If a component needs to look or behave differently, change the component itself instead of overriding its styles where it's used.
- Use the token classes for colour, such as `bg-surface-card`, `text-fg-secondary` and `border-edge-card`. Don't use raw hex, rgb or oklch values, or Tailwind palette classes like `bg-zinc-900`. If a token is missing, add it to `globals.css` with a light and a dark value, and list it in `apps/web/src/components/design-system/token-data.ts`.
- Use only Geist (`font-sans`) and Geist Mono (`font-mono`), and icons from `@solar-icons/react`.
- Match the existing sizes: 13px body text on a 20px line, 32px controls, 0.5px borders, and the radius scale on the design system page.
- A screen has one primary `Button`. Use `variant="secondary"` for the other actions.
- Check every screen in both the light and the dark theme.

## Database changes

The schema is in `apps/web/src/lib/db/schema.ts` and the migrations are in `apps/web/drizzle`.

- After changing the schema, generate a migration with a short, descriptive name:

  ```sh
  cd apps/web
  bun run db:generate --name add_run_tags
  ```

- Commit the generated migration together with the schema change.
- Don't use `db:push`. Migrations are how self-hosted users' databases get upgraded.
- Migrations run on databases that already hold data, so a new required column needs a default.
- Never edit a migration that has already shipped in a release. Add a new one instead.

## Plugins

Plugins live in `packages/engine/src/plugins`, one folder per service, each with an `index.ts` that defines the plugin and a test file next to it. To add one:

1. Open an issue describing the service, the nodes and triggers you plan to add, and how users will authenticate.
2. Create `packages/engine/src/plugins/<name>/` with the plugin definition and tests. Use an existing plugin such as `discord` or `github` as the reference.
3. Register it in `packages/engine/src/plugins/registry.ts`.
4. Add its icon to `apps/web/public/plugin-icons/<name>.svg`.
5. Add a docs page at `apps/docs/content/plugins/<name>.md`, list it in the sidebar in `apps/docs/src/lib/sidebar.ts`, and add its logo in `apps/docs/src/lib/page-logos.ts`.

## Commits

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org). Write the summary in the imperative and lower case, and describe what changes for the user:

```
feat: store files between nodes on disk or in S3 for large uploads
fix: find Node.js from version managers in the installer
docs: add remove section to Linux self-hosting guide
```

Common types are `feat`, `fix`, `docs`, `build`, `refactor`, `test` and `chore`.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make your change, with tests where it makes sense.
3. Run the checks listed under [Scripts](#scripts).
4. Open a pull request against `main`. Describe what changed and why, link the issue it closes, and add screenshots in both themes for UI changes.

Keep pull requests small enough to review in one sitting. A maintainer will review it, and may ask for changes before merging.

## License and the CLA

ChainOS is licensed under the [GNU Affero General Public License v3.0](LICENSE), and your contributions are released under it too.

Before your first pull request can be merged, you need to sign the [Contributor License Agreement](CLA.md). You keep the copyright to your work; the agreement gives the maintainer the right to license it as part of ChainOS. A bot comments on the pull request with the link, and you sign by replying with:

```
I have read the CLA Document and I hereby sign the CLA
```

You only sign once. The signature covers your earlier and later contributions.

The ChainOS name and logo are covered by the [trademark policy](TRADEMARKS.md), not by the license.

## Releases

Only the maintainer cuts releases. Don't push version tags, since every tag that starts with `v` publishes a release that self-hosted installs upgrade to.

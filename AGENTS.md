# Agent instructions

## Code quality

- Never use comments on anything The codes would be self-explanatory. So avoid using comments.
- Use refs instead of states where possible
- Only add comments when the implementation is non-obvious and devs need context for what it does and why
- Always use functions over classes
- File names should always be kebab-case

## Conventions

- Use existing patterns in surrounding code before introducing new abstractions
- Keep changes focused; avoid unrelated edits
- Do not create git commits unless explicitly asked
- after changes always check for type errors (bun run chekc-types) and formatting errors/warnings (bun run fmt:check). if you find a type error then fix it, and if you find a formatting error then run (bun run fmt) to fix the formatting.

## Design system

The app has one design system. Follow it; do not invent a new look for a screen or component.

- Before building any UI, read `apps/web/src/globals.css` for the tokens and `apps/web/src/routes/(public)/design-system.tsx` (served at `/design-system`) for how the components are meant to be used
- Build screens from the components in `apps/web/src/components/ui`. Only write new markup for something those components cannot do
- If a component is missing, add it to `apps/web/src/components/ui` in the same style as its neighbours and add a showcase box for it in `apps/web/src/components/design-system`
- If an existing component needs to look or behave differently, change the component itself so every screen gets it, rather than overriding its styles where it is used
- Use the token classes for colour, such as `bg-surface-card`, `text-fg-secondary`, `border-edge-card` and `shadow-card`. Never write raw hex, rgb or oklch values, or Tailwind palette classes like `bg-zinc-900` or `text-blue-500`, in a component or route
- If a colour, shadow or radius you need has no token, add the token to `globals.css` with both a light and a dark value, and list it in `apps/web/src/components/design-system/token-data.ts`
- Use only Geist (`font-sans`) and Geist Mono (`font-mono`). Do not add other fonts
- Match the existing sizes: 13px body text on a 20px line, 32px controls, 0.5px borders, and the radius scale shown on the design system page (7px fields, 8px buttons, 10px cards, 12px menus, 14px trays and layout islands, 16px dialogs and sheets)
- The default `Button` is the one primary action on a screen. Use `variant="secondary"` for the rest
- Every screen must work in both the dark and the light theme
- Icons come from `@solar-icons/react`. Import each icon from its own path, `@solar-icons/react/outline/<name>` for outline and `@solar-icons/react/bold/<name>` for filled. Do not add another icon set. Brand logos are the only exception and live in `apps/web/src/components/ui/brand-icons.tsx`

## Database

- generate migrations but never migrate them to database without owners concern and never use db:push
- generate migrations with a descriptive short name

## Releases

- Never release a version, and never create or push a version tag, unless the owner explicitly gives permission for that specific release. Finishing a feature, or being asked to commit or push, is not permission to release
- A release is triggered by pushing a tag that starts with `v` (for example `git tag v0.2.0 && git push origin v0.2.0`). `.github/workflows/release.yml` then builds the Docker image for x86 and ARM, pushes it to `ghcr.io/ahm0xc/chainos`, and creates the GitHub release with the tarballs, `install.sh` and `docker-compose.yml`
- Every tag is published as `latest` and becomes the installer's default download, including pre-release tags, so do not tag betas or experiments
- Before a release, make sure every schema change has a generated migration committed under `apps/web/drizzle`. Whatever is in that folder at tag time is applied to users' databases when they upgrade
- Never edit a migration that has already shipped in a release. Add a new migration instead
- Migrations must work on databases that already hold data, so a new required column needs a default
- Before tagging a release that contains a migration, start the new build against a copy of a database from the previous version with `AUTO_MIGRATE=true` and check that it comes up with the data intact
- Before tagging a release that contains a migration, also check the way back on that copy: the start must leave a backup in the `backups` folder beside the database, `self-host/start.sh restore` must put it back, and the previous build must start on the restored database
- The previous build must refuse to start on the migrated database. `apps/web/src/lib/db/migrate.ts` compares the applied migrations with the bundled ones for that
- A release cannot be taken back once users have upgraded, because their databases have already migrated. Users can roll back to the backup made before the upgrade, but they lose everything created since. Fix a bad release with a new patch version
- After the workflow finishes, check the Actions run and the release page. If a run failed after the release page was created, delete that release before re-running
- The owner picks the version number

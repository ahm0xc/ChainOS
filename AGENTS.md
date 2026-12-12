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
- Match the existing sizes: 13px body text on a 20px line, 32px controls, 0.5px borders, and the radius scale shown on the design system page (7px fields, 8px buttons, 10px cards, 12px menus, 14px trays, 16px dialogs and sheets)
- The default `Button` is the one primary action on a screen. Use `variant="secondary"` for the rest
- Every screen must work in both the dark and the light theme
- Icons come from `@phosphor-icons/react`. Do not add another icon set

## Database

- generate migrations but never migrate them to database without owners concern and never use db:push
- generate migrations with a descriptive short name

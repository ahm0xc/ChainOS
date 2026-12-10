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

## Database

- generate migrations but never migrate them to database without owners concern and never use db:push
- generate migrations with a descriptive short name

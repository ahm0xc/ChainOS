import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { themeInitScript } from "./use-theme";

test("the page follows the saved theme, and the system theme as it changes when none is saved", () => {
  const change = fc.oneof(
    fc.record({ saved: fc.constantFrom("light", "dark", "system", null) }),
    fc.record({ systemIsDark: fc.boolean() }),
  );
  fc.assert(
    fc.property(
      fc.constantFrom("light", "dark", "system", null),
      fc.boolean(),
      fc.array(change, { maxLength: 10 }),
      (initial, initialSystem, changes) => {
        let saved: string | null = initial;
        let isDark: boolean | undefined;
        const listeners: (() => void)[] = [];
        const media = {
          matches: initialSystem,
          addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
        };
        const page = {
          documentElement: {
            classList: { toggle: (_name: string, on: boolean) => (isDark = on) },
          },
        };
        new Function("localStorage", "window", "document", themeInitScript)(
          { getItem: () => saved },
          { matchMedia: () => media },
          page,
        );
        const expected = () =>
          saved === "light" || saved === "dark" ? saved === "dark" : media.matches;
        expect(isDark).toBe(expected());
        for (const step of changes) {
          if ("saved" in step) {
            saved = step.saved;
            continue;
          }
          media.matches = step.systemIsDark;
          for (const listener of listeners) listener();
          expect(isDark).toBe(expected());
        }
      },
    ),
  );
});

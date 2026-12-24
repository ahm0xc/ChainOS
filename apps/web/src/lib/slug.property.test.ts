import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { projectSlugSchema } from "./projects/schemas";
import { freeSlug, slugify } from "./slug";

const projectName = fc.oneof(
  fc.string({ unit: "grapheme", maxLength: 60 }),
  fc.stringMatching(/^[a-c -]{40,60}$/),
);

test("every name gives a slug that project settings accept", () => {
  fc.assert(
    fc.property(projectName, (name) => {
      const slug = slugify(name);
      expect(projectSlugSchema.safeParse(slug).success).toBe(true);
      expect(slugify(slug)).toBe(slug);
    }),
    { numRuns: 2000 },
  );
});

test("projects that share a name each get their own valid slug", () => {
  fc.assert(
    fc.property(projectName, fc.integer({ min: 2, max: 120 }), (name, amount) => {
      const taken = new Set<string>();
      for (let index = 0; index < amount; index++) {
        const slug = freeSlug(name, taken);
        expect(taken.has(slug)).toBe(false);
        expect(projectSlugSchema.safeParse(slug).success).toBe(true);
        taken.add(slug);
      }
    }),
  );
});

test("a name as long as a slug can be still gets a valid slug however many share it", () => {
  const taken = new Set<string>();
  for (let index = 0; index < 1100; index++) {
    const slug = freeSlug("a".repeat(60), taken);
    expect(projectSlugSchema.safeParse(slug).success).toBe(true);
    expect(taken.has(slug)).toBe(false);
    taken.add(slug);
  }
});

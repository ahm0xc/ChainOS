import { afterEach, expect, setSystemTime, test } from "bun:test";

import * as fc from "fast-check";

import { randomToken, uuidPattern, uuidv7 } from "./id";

afterEach(() => {
  setSystemTime();
});

test("ids sort in the order they were made, even when the clock stands still or goes back", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          jump: fc.integer({ min: -5000, max: 5000 }),
          amount: fc.constantFrom(1, 2, 50, 5000),
        }),
        { minLength: 1, maxLength: 6 },
      ),
      (steps) => {
        let now = Date.now();
        let previous = uuidv7();
        for (const step of steps) {
          now += step.jump;
          setSystemTime(new Date(now));
          for (let index = 0; index < step.amount; index++) {
            const id = uuidv7();
            if (!(id > previous) || !uuidPattern.test(id)) throw new Error(`${previous} ${id}`);
            previous = id;
          }
        }
      },
    ),
    { numRuns: 60 },
  );
});

test("a token has the length that was asked for", () => {
  fc.assert(
    fc.property(fc.integer({ min: 0, max: 200 }), (length) => {
      expect(randomToken(length)).toMatch(new RegExp(`^[a-z0-9]{${length}}$`));
    }),
  );
});

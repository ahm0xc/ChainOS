import { afterEach, expect, setSystemTime, test } from "bun:test";

import * as fc from "fast-check";

import { randomToken, smallestUuidv7At, uuidPattern, uuidv7 } from "./id";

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

function timeOf(id: string) {
  return Number.parseInt(id.replace(/-/g, "").slice(0, 12), 16);
}

test("the smallest id of a time sorts at or below every id made from then on", () => {
  fc.assert(
    fc.property(fc.integer({ min: 1, max: 300 }), (amount) => {
      const asked = Date.now();
      for (let index = 0; index < amount; index++) {
        const id = uuidv7();
        const made = timeOf(id);
        expect(made).toBeGreaterThanOrEqual(asked);
        expect(smallestUuidv7At(asked) <= id).toBe(true);
        expect(smallestUuidv7At(made) <= id).toBe(true);
        expect(smallestUuidv7At(made + 1) > id).toBe(true);
      }
    }),
    { numRuns: 30 },
  );
});

test("the smallest ids of two times sort like the times", () => {
  const time = fc
    .tuple(fc.integer({ min: 0, max: 0x7fffffff }), fc.integer({ min: 0, max: 0xffff }))
    .map(([high, low]) => high * 0x10000 + low);
  fc.assert(
    fc.property(time, time, (first, second) => {
      const [low, high] = [smallestUuidv7At(first), smallestUuidv7At(second)];
      expect(low).toMatch(uuidPattern);
      expect(timeOf(low)).toBe(first);
      expect(low < high).toBe(first < second);
    }),
  );
});

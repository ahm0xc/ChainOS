import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { formatDuration, formatRelativeTime } from "./format";

function millisecondsIn(text: string) {
  const minutes = /^(\d+) min (\d+) s$/.exec(text);
  if (minutes) return (Number(minutes[1]) * 60 + Number(minutes[2])) * 1000;
  const [, amount, unit] = /^([\d.]+) (ms|s)$/.exec(text)!;
  return Number(amount) * (unit === "s" ? 1000 : 1);
}

const duration = fc.oneof(
  fc.double({ min: 0, max: 10_000_000, noNaN: true }),
  fc
    .tuple(
      fc.integer({ min: 0, max: 200 }),
      fc.constantFrom(1000, 10_000, 60_000),
      fc.double({ min: -1000, max: 1000, noNaN: true }),
    )
    .map(([count, unit, offset]) => Math.max(0, count * unit + offset)),
);

test("a duration never shows 60 seconds or 1000 milliseconds, and is right to half a unit", () => {
  fc.assert(
    fc.property(duration, (ms) => {
      const text = formatDuration(ms);
      expect(text).not.toMatch(/\b60 s|\b1000 ms/);
      const allowed = text.endsWith("ms") ? 0.5 : /\.\d s$/.test(text) ? 50.5 : 500.5;
      expect(Math.abs(millisecondsIn(text) - ms)).toBeLessThanOrEqual(allowed);
    }),
    { numRuns: 5000 },
  );
});

test("a longer duration never reads as a shorter one", () => {
  fc.assert(
    fc.property(duration, duration, (a, b) => {
      const [short, long] = a <= b ? [a, b] : [b, a];
      expect(millisecondsIn(formatDuration(short))).toBeLessThanOrEqual(
        millisecondsIn(formatDuration(long)),
      );
    }),
    { numRuns: 5000 },
  );
});

test("a relative time uses the largest unit that fits", () => {
  fc.assert(
    fc.property(fc.integer({ min: -90 * 86_400_000, max: 90 * 86_400_000 }), (diff) => {
      const text = formatRelativeTime(diff, 0);
      expect(text).not.toMatch(/\b60 minutes|\b24 hours/);
      if (Math.abs(diff) < 60_000) expect(text).toBe("just now");
    }),
    { numRuns: 5000 },
  );
});

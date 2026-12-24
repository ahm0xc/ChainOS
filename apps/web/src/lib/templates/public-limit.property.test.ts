import { expect, test } from "bun:test";

import * as fc from "fast-check";

import "~/lib/runner/test-database";

const { allowPublicTemplateRequest, clientIpOf } = await import("./public-limit");

const windowMs = 60_000;
const limit = 60;

test("each address gets the limit in every window, whatever other addresses do", () => {
  let now = performance.now();
  let round = 0;
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          ip: fc.constantFrom("a", "b", "c"),
          amount: fc.integer({ min: 1, max: 70 }),
          wait: fc.constantFrom(0, 1000, 30_000, 59_999, 60_000),
        }),
        { maxLength: 12 },
      ),
      (steps) => {
        round++;
        const model = new Map<string, { count: number; resetAt: number }>();
        for (const step of steps) {
          now += step.wait;
          for (let index = 0; index < step.amount; index++) {
            const known = model.get(step.ip);
            const current =
              known && known.resetAt > now ? known : { count: 0, resetAt: now + windowMs };
            const allowed = current.count < limit;
            if (allowed) current.count++;
            model.set(step.ip, current);
            expect(allowPublicTemplateRequest(`${round}-${step.ip}`, now)).toBe(allowed);
          }
        }
      },
    ),
  );
});

test("a client cannot choose its own address behind a known number of proxies", () => {
  const address = fc.ipV4();
  fc.assert(
    fc.property(
      fc.array(address, { maxLength: 4 }),
      fc.array(address, { minLength: 1, maxLength: 4 }),
      (claimed, added) => {
        const headers = { "x-forwarded-for": [...claimed, ...added].join(", ") };
        const request = new Request("http://localhost", { headers });
        expect(clientIpOf(request, added.length)).toBe(added[0]!);
      },
    ),
  );
});

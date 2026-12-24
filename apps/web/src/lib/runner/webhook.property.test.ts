import { expect, test } from "bun:test";

import type { JsonValue } from "@repo/engine/graph";
import * as fc from "fast-check";

import "./test-database";

const { parseBody, readLimited, responseOf } = await import("./webhook");

const headerName = fc.oneof(
  fc.constantFrom(
    "Set-Cookie",
    "set-cookie",
    "SET-COOKIE",
    "Clear-Site-Data",
    "Service-Worker-Allowed",
    "Strict-Transport-Security",
    "Content-Security-Policy",
    "X-Content-Type-Options",
    "Content-Type",
  ),
  fc.stringMatching(/^[A-Za-z][A-Za-z0-9-]{0,15}$/),
);
const headers = fc.dictionary(headerName, fc.stringMatching(/^[A-Za-z0-9 ;=/'-]{0,30}$/));
const body = fc.jsonValue() as fc.Arbitrary<JsonValue>;

test("no reply can act as the app, whatever headers a workflow writes", () => {
  fc.assert(
    fc.property(fc.integer({ min: 200, max: 599 }), headers, body, (status, authored, content) => {
      const response = responseOf(status, authored, content);
      expect(response.status).toBe(status);
      for (const name of [
        "set-cookie",
        "clear-site-data",
        "service-worker-allowed",
        "strict-transport-security",
      ]) {
        expect(response.headers.has(name)).toBe(false);
      }
      const policy = response.headers.get("content-security-policy")!;
      expect(policy).toContain("sandbox allow-downloads");
      expect(policy).not.toContain("allow-same-origin");
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      if ([204, 205, 304].includes(status)) expect(response.body).toBeNull();
    }),
    { numRuns: 1000 },
  );
});

test("a JSON body is read back as it was sent", () => {
  fc.assert(
    fc.property(body, fc.constantFrom("application/json", "", "text/plain"), (value, type) => {
      const expected = JSON.parse(JSON.stringify(value));
      expect(parseBody(JSON.stringify(value), type)).toEqual(expected);
    }),
  );
});

test("form fields are read however the content type is written", () => {
  const casing = fc.array(fc.boolean(), { minLength: 40, maxLength: 40 });
  fc.assert(
    fc.property(fc.dictionary(fc.string(), fc.string()), casing, (fields, upper) => {
      const type = [..."application/x-www-form-urlencoded; charset=utf-8"]
        .map((char, index) => (upper[index] ? char.toUpperCase() : char))
        .join("");
      const text = new URLSearchParams(fields).toString();
      const expected = Object.fromEntries(new URLSearchParams(text));
      expect(parseBody(text, type)).toEqual(text ? expected : null);
    }),
  );
});

test("a body is read in full up to the limit and refused one byte over it", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.array(fc.uint8Array({ maxLength: 40 }), { maxLength: 6 }),
      fc.nat(200),
      async (chunks, limit) => {
        const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
        const request = new Request("http://localhost/", {
          method: "POST",
          body: new ReadableStream({
            start(controller) {
              for (const chunk of chunks) controller.enqueue(chunk);
              controller.close();
            },
          }),
        });
        const text = await readLimited(request, limit);
        if (total > limit) expect(text).toBeNull();
        else expect(text).toBe(new TextDecoder().decode(Buffer.concat(chunks)));
      },
    ),
  );
});

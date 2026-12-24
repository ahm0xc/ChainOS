import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { sameOriginReturnPath, templateShareReturnPath, withReturnQuery } from "./return-path";

const origin = "https://app.example.com";

const pathPiece = fc.constantFrom(
  "/",
  "//",
  ".",
  "..",
  "/.",
  "/..",
  "\\",
  "%2f",
  "%5c",
  "@",
  ":",
  "evil.com",
  "t",
  "projects",
  "?",
  "#",
  "\t",
  "\n",
  " ",
  "https:",
);

const anyPath = fc.oneof(
  fc.array(pathPiece, { maxLength: 10 }).map((pieces) => pieces.join("")),
  fc.array(pathPiece, { maxLength: 10 }).map((pieces) => `/${pieces.join("")}`),
  fc.webPath(),
  fc.string(),
);

test("a return path never leaves the app", () => {
  fc.assert(
    fc.property(anyPath, (value) => {
      const path = sameOriginReturnPath(value);
      if (path === null) return;
      expect(new URL(path, origin).origin).toBe(origin);
      expect(path.startsWith("//")).toBe(false);
    }),
    { numRuns: 5000 },
  );
});

test("adding a query to a return path keeps it in the app", () => {
  fc.assert(
    fc.property(anyPath, fc.string({ unit: "grapheme" }), (value, status) => {
      const path = withReturnQuery(value, { status });
      if (path === null) return;
      const url = new URL(path, origin);
      expect(url.origin).toBe(origin);
      expect(url.searchParams.get("status")).toBe(status);
    }),
    { numRuns: 5000 },
  );
});

test("a shared template path always names a template", () => {
  fc.assert(
    fc.property(anyPath, (value) => {
      const path = templateShareReturnPath(value);
      if (path !== null) expect(path).toMatch(/^\/t\/[^/?#]+/);
    }),
  );
});

test.each(["/.//evil.com", "/a/..//evil.com", "/./\t/evil.com"])("%j is not followed", (path) => {
  expect(sameOriginReturnPath(path)).toBeNull();
});

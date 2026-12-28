import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { createReleaseLookup } from "./release-lookup";

const minute = 60_000;
const realFetch = globalThis.fetch;
const outbound = { calls: 0 };

function stubFetch(respond: () => Response) {
  globalThis.fetch = (async () => {
    outbound.calls += 1;
    return respond();
  }) as unknown as typeof fetch;
}

function release() {
  return Response.json({ tag_name: "v9.9.9", html_url: "https://example.com/v9.9.9" });
}

beforeEach(() => {
  outbound.calls = 0;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("release lookup", () => {
  test("100 lookups over five hours reach GitHub once an hour", async () => {
    stubFetch(release);
    const lookUp = createReleaseLookup();
    for (let index = 0; index < 100; index++) {
      expect(await lookUp(index * 3 * minute)).toEqual({
        tagName: "v9.9.9",
        url: "https://example.com/v9.9.9",
      });
    }
    expect(outbound.calls).toBe(5);
  });

  test("100 lookups at the same moment share one request", async () => {
    stubFetch(release);
    const lookUp = createReleaseLookup();
    await Promise.all(Array.from({ length: 100 }, () => lookUp(0)));
    expect(outbound.calls).toBe(1);
  });

  test("100 failing lookups over fifty minutes reach GitHub once every five minutes", async () => {
    stubFetch(() => new Response("rate limited", { status: 403 }));
    const lookUp = createReleaseLookup();
    for (let index = 0; index < 100; index++) {
      await expect(lookUp(index * 30_000)).rejects.toThrow("GitHub answered 403");
    }
    expect(outbound.calls).toBe(10);
  });

  test("a lookup after a failure has expired can succeed", async () => {
    stubFetch(() => new Response("rate limited", { status: 403 }));
    const lookUp = createReleaseLookup();
    await expect(lookUp(0)).rejects.toThrow("GitHub answered 403");
    stubFetch(release);
    await expect(lookUp(4 * minute)).rejects.toThrow("GitHub answered 403");
    expect(await lookUp(5 * minute)).toMatchObject({ tagName: "v9.9.9" });
    expect(outbound.calls).toBe(2);
  });
});

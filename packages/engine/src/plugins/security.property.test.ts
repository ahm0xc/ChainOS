import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BlockList } from "node:net";

import * as fc from "fast-check";

import { executeWorkflow } from "../execute.ts";
import { parseTemplate, resolveJsonSource } from "../expressions.ts";
import type { GraphNode, JsonValue } from "../graph.ts";
import { sendHttpRequest } from "../http.ts";
import { isPrivateAddress } from "../network-guard.ts";
import { defaultLimits } from "../types.ts";
import type { EngineHost } from "../types.ts";
import { createPluginHttp } from "./context.ts";
import { inferredNameOf, joinPath, pathOf } from "./dropbox/files.ts";
import { mimeHeaderOf } from "./files.ts";
import { replySubjectOf } from "./icloud-mail/compose.ts";
import { isEnclosedQuery } from "./search-query.ts";
import { enteredCellOf } from "./sheets/sheet.ts";
import { cacheToken } from "./token-cache.ts";

const binary = fc.string({ unit: "binary", maxLength: 60 });

describe("private addresses", () => {
  const blocked = new BlockList();
  for (const [address, bits] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["224.0.0.0", 3],
  ] as const) {
    blocked.addSubnet(address, bits, "ipv4");
  }
  const edge = fc.constantFrom(
    0,
    1,
    9,
    10,
    11,
    63,
    64,
    100,
    126,
    127,
    128,
    168,
    169,
    172,
    192,
    254,
  );
  const octet = fc.oneof(edge, fc.nat(255));
  const ipv4 = fc.tuple(octet, octet, octet, octet).map((parts) => parts.join("."));

  test("no private IPv4 address is taken for a public one, however it is written in IPv6", () => {
    fc.assert(
      fc.property(ipv4, (address) => {
        const [a, b, c, d] = address.split(".").map(Number) as [number, number, number, number];
        const groups = `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
        if (!blocked.check(address, "ipv4")) return;
        for (const form of [
          address,
          `::ffff:${address}`,
          `::FFFF:${groups}`,
          `0:0:0:0:0:ffff:${groups}`,
          `::${address}`,
          `64:ff9b::${address}`,
          `2002:${groups}::1`,
        ]) {
          expect([form, isPrivateAddress(form)]).toEqual([form, true]);
        }
      }),
      { numRuns: 5000 },
    );
  });

  test("text that is not an address is never taken for a public one", () => {
    fc.assert(
      fc.property(binary, (text) => {
        fc.pre(!/^[\da-f.:]+$/i.test(text));
        expect(isPrivateAddress(text)).toBe(true);
      }),
    );
  });
});

describe("redirects", () => {
  let first: ReturnType<typeof Bun.serve>;
  let second: ReturnType<typeof Bun.serve>;
  let received: Headers;

  beforeAll(() => {
    second = Bun.serve({
      port: 0,
      fetch(request) {
        received = request.headers;
        return new Response("ok");
      },
    });
    first = Bun.serve({
      port: 0,
      fetch: () => Response.redirect(`http://127.0.0.1:${second.port}/`, 302),
    });
  });

  afterAll(async () => {
    await first.stop(true);
    await second.stop(true);
  });

  test("no header that could hold a credential follows to another site", async () => {
    const name = fc.oneof(
      fc.constantFrom("Authorization", "cookie", "X-API-KEY", "Proxy-Authorization"),
      fc.stringMatching(/^x-[a-z][a-z0-9-]{0,10}[a-z]$/),
    );
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(name, { minLength: 1, maxLength: 5 }), async (names) => {
        await sendHttpRequest({
          method: "GET",
          url: `http://127.0.0.1:${first.port}/`,
          headers: Object.fromEntries(names.map((item) => [item, "very-secret"])),
          body: null,
          timeoutMs: 5000,
          retries: 0,
          failOnErrorStatus: true,
          maxResponseBytes: 1024,
          allowPrivateNetwork: true,
        });
        expect(JSON.stringify([...received])).not.toContain("very-secret");
      }),
      { numRuns: 60 },
    );
  });
});

describe("values cannot change what a request does", () => {
  test("a value inside JSON quotes is read back as that value and nothing else", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.stringMatching(/^[a-z "\\]{0,8}$/), binary), { maxLength: 5 }),
        async (pairs) => {
          const source = `{${pairs
            .map(
              ([label], index) =>
                `"k${index}": ${JSON.stringify(label).slice(0, -1)}{{ ${index} }}"`,
            )
            .join(", ")}, "end": true}`.replace("{,", "{");
          const evaluate = async (expression: string): Promise<JsonValue> =>
            pairs[Number(expression)]![1];
          const resolved = await resolveJsonSource(source, evaluate);
          expect(JSON.parse(resolved as string)).toEqual({
            ...Object.fromEntries(
              pairs.map(([label, value], index) => [`k${index}`, label + value]),
            ),
            end: true,
          });
        },
      ),
      { numRuns: 1000 },
    );
  });

  test("the text around expressions is kept, and quoted braces do not end an expression", () => {
    const text = fc.stringMatching(/^[^{}]{0,8}$/);
    const expression = fc.oneof(
      fc.stringMatching(/^[a-z.]{1,8}$/),
      fc.constantFrom("'}}'", "{ a: { b: 1 } }", '"\\"}}"', "`}}`"),
    );
    fc.assert(
      fc.property(text, fc.array(fc.tuple(expression, text), { maxLength: 5 }), (start, rest) => {
        const source = start + rest.map(([value, after]) => `{{ ${value} }}${after}`).join("");
        const parts = parseTemplate(source);
        const expressions = parts.filter((part) => part.kind === "expression");
        expect(expressions.map((part) => part.value)).toEqual(rest.map(([value]) => value));
        const texts = parts.filter((part) => part.kind === "text").map((part) => part.value);
        expect(texts.join("")).toBe(start + rest.map(([, after]) => after).join(""));
      }),
      { numRuns: 1000 },
    );
  });

  test("an ID made of dots never reaches another endpoint", async () => {
    const dot = fc.constantFrom(".", "%2e", "%2E", "..", ".%2e", "%2E.", "%2e%2E", ".\t.", ".\n");
    const slash = fc.constantFrom("/", "\\");
    const http = createPluginHttp({
      hosts: ["api.example.com"],
      pluginName: "Example",
      limits: defaultLimits,
    });
    await fc.assert(
      fc.asyncProperty(dot, slash, slash, async (id, before, after) => {
        const url = `https://api.example.com/users${before}${id}${after}keys`;
        await expect(http.request({ method: "DELETE", url })).rejects.toThrow("only dots");
      }),
    );
  });

  test("a search that is accepted cannot undo the condition added to it", () => {
    const piece = fc.constantFrom("(", ")", "'", '"', "\\", " ", "a", "or", ":", "=");
    const search = fc.array(piece, { maxLength: 12 }).map((pieces) => pieces.join(""));
    fc.assert(
      fc.property(search, (query) => {
        if (!isEnclosedQuery(query)) return;
        expect(isEnclosedQuery(`(${query}) x`)).toBe(true);
        expect(isEnclosedQuery(`${query})`)).toBe(false);
      }),
      { numRuns: 5000 },
    );
  });

  test("data cannot bring a formula into a sheet", () => {
    const start = fc.constantFrom("=", " =", "\t=", "\n=", "+", "-", "", "'");
    fc.assert(
      fc.property(start, binary, (prefix, rest) => {
        const entered = enteredCellOf(prefix + rest, () => false);
        expect(String(entered)).not.toMatch(/^\s*=/);
        if (entered !== prefix + rest) expect(entered).toBe(`'${prefix}${rest}`);
      }),
      { numRuns: 2000 },
    );
  });

  test("no text can add a mail or file header", () => {
    fc.assert(
      fc.property(binary, fc.constantFrom("\r\n", "\n", "\r"), binary, (a, lineBreak, b) => {
        expect(replySubjectOf(`${a}${lineBreak}${b}`)).not.toMatch(/[\r\n]/);
        expect(mimeHeaderOf(`${a}${lineBreak}${b}`)).toBe("application/octet-stream");
      }),
    );
  });

  test("a file name never leaves the folder that was chosen", () => {
    const name = fc
      .array(fc.constantFrom("..", ".", "/", "\\", "a", "secret.txt", " "), { maxLength: 6 })
      .map((parts) => parts.join(""));
    fc.assert(
      fc.property(name, (value) => {
        let path: string;
        try {
          path = pathOf(joinPath("/Reports", inferredNameOf(value)), "a path");
        } catch {
          return;
        }
        expect(new URL(path, "https://x.test").pathname).toMatch(/^\/Reports(\/|$)/);
      }),
      { numRuns: 2000 },
    );
  });
});

test("a cached token is only given for its own key, and expired ones do not pile up", () => {
  const cache = new Map<string, { token: string; expiresAt: number }>();
  fc.assert(
    fc.property(
      fc.array(fc.tuple(fc.nat(20), fc.integer({ min: -1000, max: 1_000_000 }))),
      (tokens) => {
        cache.clear();
        for (const [index, lifetime] of tokens) {
          const now = Date.now();
          cacheToken(cache, `k${index}`, { token: `t${index}`, expiresAt: now + lifetime });
          const expired = [...cache].filter(
            ([key, item]) => key !== `k${index}` && item.expiresAt <= now,
          );
          expect(expired).toEqual([]);
        }
        for (const [key, item] of cache) expect(item.token).toBe(key.replace("k", "t"));
      },
    ),
  );
});

test("a webhook reply is either sent with valid headers or fails its step and says why", async () => {
  const node = (id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode => ({
    id,
    type,
    key: id,
    position: { x: 0, y: 0 },
    config,
    onError: "stop",
  });
  await fc.assert(
    fc.asyncProperty(
      fc.oneof(fc.constantFrom("X-Ok", "X Bad", "X-Bad\n", "é", ":"), binary),
      fc.oneof(fc.constantFrom("fine", "two\nlines", "\0", "日本"), binary),
      async (key, value) => {
        fc.pre(!key.includes("{{") && !value.includes("{{"));
        const sent: { headers: Record<string, string> }[] = [];
        const result = await executeWorkflow({
          graph: {
            nodes: [
              node("start", "manual_trigger"),
              node("reply", "respond_webhook", {
                status: "200",
                headers: [{ key, value }],
                body: "",
              }),
            ],
            edges: [{ id: "e", source: "start", sourceHandle: "out", target: "reply" }],
          },
          triggerNodeId: "start",
          triggerPayload: null,
          secrets: {},
          installedPlugins: {},
          run: { id: "r", resumeUrl: "", resumeFormUrl: "" },
          host: {
            respond: (reply: (typeof sent)[number]) => sent.push(reply),
          } as unknown as EngineHost,
          limits: defaultLimits,
          onStep: async () => undefined,
        } as Parameters<typeof executeWorkflow>[0]);
        if (result.status === "success") new Headers(sent[0]!.headers);
        else expect(result.error?.message).toContain("is not valid");
        expect(sent.length).toBe(result.status === "success" ? 1 : 0);
      },
    ),
    { numRuns: 150 },
  );
}, 20_000);

import { describe, expect, test } from "bun:test";

import type { WorkflowGraph } from "@repo/engine/graph";

import { findLeaks, findTextLeaks } from "./leaks";

function graphWith(config: WorkflowGraph["nodes"][number]["config"]): WorkflowGraph {
  return {
    nodes: [
      {
        id: "n1",
        type: "http_request",
        key: "http_1",
        position: { x: 0, y: 0 },
        config,
        onError: "stop",
      },
    ],
    edges: [],
  };
}

describe("findLeaks", () => {
  test("flags secret values written into notes and section titles", () => {
    const leaks = findLeaks(
      {
        ...graphWith({ url: "https://example.com" }),
        annotations: [
          {
            id: "a1",
            kind: "note",
            position: { x: 0, y: 0 },
            size: { width: 240, height: 160 },
            color: "amber",
            text: "Use super-secret-value here",
          },
          {
            id: "a2",
            kind: "section",
            position: { x: 0, y: 0 },
            size: { width: 480, height: 280 },
            color: "gray",
            title: "Authentication",
          },
        ],
      },
      ["super-secret-value"],
    );
    expect(leaks).toEqual([
      expect.objectContaining({ nodeId: "a1", path: "text", kind: "secret-value" }),
    ]);
  });

  test("flags known secret values of 8 or more characters", () => {
    const leaks = findLeaks(
      graphWith({ url: "https://example.com", body: "prefix-super-secret-value" }),
      ["short", "super-secret-value"],
    );
    expect(leaks).toEqual([
      expect.objectContaining({
        nodeId: "n1",
        nodeKey: "http_1",
        path: "config.body",
        kind: "secret-value",
      }),
    ]);
    expect(leaks[0]?.message).not.toContain("super-secret-value");
  });

  test("ignores secret values shorter than 8 characters", () => {
    expect(findLeaks(graphWith({ body: "abc1234" }), ["abc1234"])).toEqual([]);
  });

  test("flags pasted credentials outside expressions", () => {
    const leaks = findLeaks(
      graphWith({
        headers: [{ key: "Authorization", value: "Bearer sk-abcdefghijklmnopqrstuvwxyz" }],
        url: "https://user:pass@example.com/v1?token=abcd1234efgh",
        note: "ghp_abcdefghijklmnopqrstuv",
      }),
      [],
    );
    expect(leaks.some((leak) => leak.kind === "token-pattern")).toBe(true);
    expect(leaks.every((leak) => !leak.message.includes("sk-abcdefghijklmnopqrstuvwxyz"))).toBe(
      true,
    );
    expect(leaks.every((leak) => !leak.message.includes("ghp_abcdefghijklmnopqrstuv"))).toBe(true);
  });

  test("does not flag secrets referenced through expressions", () => {
    const leaks = findLeaks(
      graphWith({
        headers: [{ key: "Authorization", value: "Bearer {{ secrets.API_KEY }}" }],
        url: "https://example.com?token={{ secrets.TOKEN }}",
        password: "{{ secrets.PASSWORD }}",
      }),
      [],
    );
    expect(leaks).toEqual([]);
  });

  test("flags sensitive keys that contain auth, token or api key names", () => {
    const leaks = findLeaks(
      graphWith({
        headers: [
          { key: "X-Api-Key", value: "abcd1234efgh" },
          { key: "X-Auth-Token", value: "ijklmnop1234" },
        ],
      }),
      [],
    );
    expect(leaks.some((leak) => leak.kind === "token-pattern")).toBe(true);
    expect(leaks.every((leak) => !leak.message.includes("abcd1234efgh"))).toBe(true);
  });

  test("does not flag short sensitive header values or expression values", () => {
    expect(
      findLeaks(
        graphWith({
          headers: [
            { key: "X-Api-Key", value: "short" },
            { key: "X-Auth-Token", value: "{{ secrets.TOKEN }}" },
          ],
        }),
        [],
      ),
    ).toEqual([]);
  });

  test("flags extra token prefixes, JWTs and PEM blocks", () => {
    const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart";
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIBOgIBAAJBAK\n-----END RSA PRIVATE KEY-----";
    const leaks = findLeaks(
      graphWith({
        a: "sk_test_abcdefghijklmnopqrstuv",
        b: "pk_live_abcdefghijklmnopqrstuv",
        c: "rk_live_abcdefghijklmnopqrstuv",
        d: "whsec_abcdefghijklmnopqrstuv",
        e: "gho_abcdefghijklmnopqrstuv",
        f: "ghs_abcdefghijklmnopqrstuv",
        g: "glpat-abcdefghijklmnop",
        h: "xoxa-abcdefghijklmnop",
        i: "xapp-abcdefghijklmnop",
        j: "SG.abcdefghijklmnopqrstuv",
        k: "ya29.abcdefghijklmnopqrstuv",
        l: jwt,
        m: pem,
      }),
      [],
    );
    expect(leaks.filter((leak) => leak.kind === "token-pattern").length).toBeGreaterThanOrEqual(13);
    expect(leaks.every((leak) => !leak.message.includes("sk_test_"))).toBe(true);
    expect(leaks.every((leak) => !leak.message.includes(jwt))).toBe(true);
  });

  test("flags extra query secret parameters", () => {
    const leaks = findLeaks(
      graphWith({
        url: "https://example.com/v1?access_token=abcd1234efgh&signature=ijklmnop12",
      }),
      [],
    );
    expect(leaks.some((leak) => leak.kind === "token-pattern")).toBe(true);
  });

  test("flags ChainOS webhook and form trigger URLs", () => {
    const leaks = findLeaks(
      graphWith({
        hook: "https://app.chainos.run/api/hooks/tok_live_example",
        form: "https://example.com/f/formtoken123",
      }),
      [],
    );
    expect(leaks.some((leak) => leak.message.includes("could trigger that workflow"))).toBe(true);
    expect(leaks.every((leak) => !leak.message.includes("tok_live_example"))).toBe(true);
    expect(leaks.every((leak) => !leak.message.includes("formtoken123"))).toBe(true);
  });

  test("does not flag ordinary URLs or prose", () => {
    expect(
      findLeaks(
        graphWith({
          url: "https://example.com/docs/hooks",
          note: "Call the webhook after the form is submitted.",
        }),
        [],
      ),
    ).toEqual([]);
  });
});

describe("findTextLeaks", () => {
  test("blocks known secret values in public text", () => {
    const leaks = findTextLeaks({ description: "Use super-secret-value in the header." }, [
      "super-secret-value",
    ]);
    expect(leaks).toEqual([
      expect.objectContaining({
        nodeKey: "description",
        kind: "secret-value",
      }),
    ]);
    expect(leaks[0]?.message).not.toContain("super-secret-value");
  });

  test("warns on token patterns in names, notes and creator text", () => {
    const leaks = findTextLeaks(
      {
        name: "ghp_abcdefghijklmnopqrstuv",
        summary: "A normal summary",
        creatorName: "Ada",
        requirementNotes: { plugins: {}, secrets: { API_KEY: "sk_live_abcdefghijklmnopqrstuv" } },
      },
      [],
    );
    expect(leaks.some((leak) => leak.nodeKey === "name" && leak.kind === "token-pattern")).toBe(
      true,
    );
    expect(
      leaks.some((leak) => leak.nodeKey === "secret note API_KEY" && leak.kind === "token-pattern"),
    ).toBe(true);
    expect(leaks.every((leak) => !leak.message.includes("ghp_abcdefghijklmnopqrstuv"))).toBe(true);
  });

  test("does not flag expressions or ordinary prose", () => {
    expect(
      findTextLeaks(
        {
          name: "Notify Discord",
          summary: "Post a message when a form is submitted.",
          description: "Read {{ secrets.API_KEY }} and call the API.",
          creatorName: "Ada",
          requirementNotes: {
            plugins: { "discord:bot:1": "Create a bot in Discord." },
            secrets: { STRIPE_KEY: "Stripe dashboard API keys page." },
          },
        },
        [],
      ),
    ).toEqual([]);
  });
});

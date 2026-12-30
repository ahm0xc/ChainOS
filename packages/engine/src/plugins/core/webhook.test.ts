import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import { coreConfigSchemas } from "./schemas.ts";
import { webhookAccessOf, webhookIssue, webhookPayloadOf } from "./webhook.ts";

const schema = coreConfigSchemas.webhook_trigger;

const request = {
  method: "POST",
  headers: { "x-kept": "yes" },
  query: {},
  body: { a: 1 },
  text: '{"a":1}',
};

describe("webhook trigger settings", () => {
  test("a webhook saved before these settings existed is open and replies at once", () => {
    const config = schema.parse({ method: "POST", respond: "immediately" });
    expect(webhookIssue({ method: "POST", respond: "immediately" })).toBeNull();
    expect(webhookAccessOf(config)).toEqual({
      auth: { type: "none" },
      allowedIps: [],
      allowedOrigins: [],
      ignoreBots: false,
      acceptFiles: false,
      respond: "immediately",
      response: { status: null, headers: {}, body: "" },
    });
    expect(webhookPayloadOf(request, config)).toEqual({
      method: "POST",
      headers: { "x-kept": "yes" },
      query: {},
      body: { a: 1 },
    });
  });

  test("a credential can only be the name of a project secret", () => {
    for (const field of ["authPassword", "authHeaderValue", "jwtKey", "hmacSecret"]) {
      expect(schema.safeParse({ [field]: "hunter2" }).success).toBe(false);
      expect(schema.safeParse({ [field]: "{{ secrets.A }} and more" }).success).toBe(false);
      expect(schema.safeParse({ [field]: "{{ trigger.body.password }}" }).success).toBe(false);
      expect(schema.safeParse({ [field]: "{{ secrets.HOOK_SECRET }}" }).success).toBe(true);
      expect(schema.safeParse({ [field]: "{{secrets.HOOK_SECRET}}" }).success).toBe(true);
    }
  });

  test("each kind of authentication names what is missing", () => {
    const issues: [Record<string, JsonValue>, RegExp | null][] = [
      [{ auth: "basic" }, /username/],
      [{ auth: "basic", authUsername: "u" }, /password/],
      [{ auth: "basic", authUsername: "u", authPassword: "plain" }, /project secret/],
      [{ auth: "basic", authUsername: "u", authPassword: "{{ secrets.P }}" }, null],
      [{ auth: "header", authHeaderValue: "{{ secrets.K }}" }, /header name/],
      [{ auth: "header", authHeaderName: "bad name", authHeaderValue: "{{ secrets.K }}" }, /valid/],
      [{ auth: "header", authHeaderName: "X-Key", authHeaderValue: "{{ secrets.K }}" }, null],
      [{ auth: "jwt" }, /JWT/],
      [{ auth: "jwt", jwtKey: "{{ secrets.K }}" }, null],
      [{ auth: "hmac", hmacHeader: "X-Sig" }, /signing secret/],
      [{ auth: "hmac", hmacSecret: "{{ secrets.K }}" }, /signature header/],
      [{ auth: "hmac", hmacSecret: "{{ secrets.K }}", hmacHeader: "X-Sig" }, null],
      [{ auth: "none", authPassword: "left behind" }, /project secret/],
    ];
    for (const [config, expected] of issues) {
      const issue = webhookIssue(config);
      if (expected === null) expect(issue).toBeNull();
      else expect(issue).toMatch(expected);
    }
  });

  test("addresses, origins and the status code are checked", () => {
    expect(webhookIssue({ ipAllowlist: "203.0.113.7, 10.0.0.0/8\n2001:db8::/32" })).toBeNull();
    expect(webhookIssue({ ipAllowlist: "203.0.113.999" })).toMatch(/allowlist/);
    expect(webhookIssue({ ipAllowlist: "10.0.0.0/33" })).toMatch(/allowlist/);
    expect(webhookIssue({ ipAllowlist: "example.com" })).toMatch(/allowlist/);
    expect(webhookIssue({ allowedOrigins: "https://app.example.com, *" })).toBeNull();
    expect(webhookIssue({ allowedOrigins: "https://app.example.com/path" })).toMatch(/origin/);
    expect(webhookIssue({ allowedOrigins: "app.example.com" })).toMatch(/origin/);
    expect(webhookIssue({ responseCode: "204" })).toBeNull();
    expect(webhookIssue({ responseCode: "99" })).toMatch(/status code/);
    expect(webhookIssue({ responseHeaders: [{ key: "Bad Header", value: "x" }] })).toMatch(
      /reply header/,
    );
  });

  test("the payload grows only by what was turned on", () => {
    const config = schema.parse({ rawBody: "yes", files: "yes", auth: "jwt" });
    expect(webhookPayloadOf({ ...request, claims: { sub: "u" } }, config)).toEqual({
      method: "POST",
      headers: { "x-kept": "yes" },
      query: {},
      body: { a: 1 },
      rawBody: '{"a":1}',
      files: {},
      jwt: { sub: "u" },
    });
  });

  test("a Respond to Webhook reply ignores the trigger's own reply settings", () => {
    const access = webhookAccessOf(
      schema.parse({
        respond: "node",
        responseCode: "201",
        responseHeaders: [{ key: "X-A", value: "1" }],
        responseBody: "ignored",
      }),
    );
    expect(access.response).toEqual({ status: null, headers: {}, body: "" });
  });
});

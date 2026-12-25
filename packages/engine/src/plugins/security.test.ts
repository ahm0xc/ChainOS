import { describe, expect, test } from "bun:test";

import { resolveJsonSource } from "../expressions.ts";
import type { JsonValue } from "../graph.ts";
import { defaultLimits } from "../types.ts";
import { emailOf as clerkEmailOf } from "./clerk/input.ts";
import { shapeOf as clerkShapeOf } from "./clerk/shape.ts";
import { createPluginHttp } from "./context.ts";
import { inferredNameOf, joinPath, mimeTypeOfName, pathOf } from "./dropbox/files.ts";
import { formDataOf } from "./elevenlabs/api.ts";
import { mimeHeaderOf } from "./files.ts";
import { replySubjectOf } from "./icloud-mail/compose.ts";
import { serializeCalendar } from "./icloud/ics.ts";
import { parseRule } from "./icloud/recurrence.ts";
import { eventsOfResource } from "./icloud/shape.ts";
import { durationMsOf } from "./icloud/time.ts";
import { newCalendarOf } from "./icloud/write.ts";
import { priorityOf } from "./linear/input.ts";
import { blocksFromMarkdown, richTextOf } from "./notion/blocks.ts";
import { answerOf } from "./openrouter/chat.ts";
import { nodeOf } from "./registry.ts";
import { isEnclosedQuery } from "./search-query.ts";
import { emojiNameOf } from "./slack/input.ts";
import { eventPayloadOf as slackPayloadOf } from "./slack/webhook.ts";
import { fileUrlOf } from "./typeform/input.ts";
import { deploymentOf } from "./vercel/input.ts";

const slowMs = 1500;

function elapsedOf(work: () => unknown) {
  const startedAt = performance.now();
  try {
    work();
  } catch (error) {
    if (!(error instanceof Error)) throw error;
  }
  return performance.now() - startedAt;
}

describe("text from outside cannot stall the server", () => {
  const cases: Record<string, () => unknown> = {
    "a model answer full of spaces": () => answerOf(`{${" ".repeat(300_000)}x`, "json_object"),
    "Markdown with many links": () => richTextOf("`a`[a](".repeat(50_000)),
    "Markdown with open brackets": () => richTextOf("[".repeat(300_000)),
    "a Markdown fence of spaces": () => blocksFromMarkdown(`\`\`\`${" ".repeat(300_000)}!`),
    "Markdown with line separators": () =>
      blocksFromMarkdown(`# ${" ".repeat(100_000)}\u2028x\u2028y`),
    "an email address of dots": () => clerkEmailOf(`a@${".".repeat(200_000)}@`),
    "an emoji of colons": () => emojiNameOf(`a${":".repeat(200_000)}a`),
    "a deployment of slashes": () => deploymentOf(`a${"/".repeat(200_000)}\nx`),
  };
  for (const [name, work] of Object.entries(cases)) {
    test(name, () => expect(elapsedOf(work)).toBeLessThan(slowMs));
  }

  test("an invitation with a costly recurrence", () => {
    const days = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
    const weekdays = days.flatMap((day) => [-5, -4, -3, -2, -1, 1, 2, 3, 4, 5].map((n) => n + day));
    const dates = Array.from({ length: 50_000 }, (_, index) =>
      new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString().replace(/[-:]|\.\d+/g, ""),
    );
    const data = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:1",
      "DTSTART:00010101T000000Z",
      `RRULE:FREQ=MONTHLY;BYSETPOS=366;BYDAY=${weekdays.join(",")}`,
      `RDATE:${dates.join(",")}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    const range = {
      fromMs: Date.UTC(2026, 0, 1),
      untilMs: Date.UTC(2027, 0, 1),
      zone: null,
      budget: { steps: 3_000_000 },
    };
    const startedAt = performance.now();
    const { events, isComplete } = eventsOfResource(
      { id: "1", url: "", etag: null, data } as never,
      "home",
      range,
      true,
    );
    expect(performance.now() - startedAt).toBeLessThan(slowMs);
    expect(events.length).toBeLessThanOrEqual(2000);
    expect(isComplete).toBe(false);
    expect(parseRule("FREQ=MONTHLY;BYDAY=99MO")).toBeNull();
    expect(durationMsOf(`P${"9".repeat(30)}D`)).toBeNull();
  });
});

describe("values cannot change what a request does", () => {
  test("a plugin address with dots in place of an ID is not sent", async () => {
    const http = createPluginHttp({
      hosts: ["api.example.com"],
      pluginName: "Example",
      limits: defaultLimits,
    });
    for (const id of ["..", "%2e%2E", "."]) {
      await expect(
        http.request({ method: "DELETE", url: `https://api.example.com/users/${id}/keys` }),
      ).rejects.toThrow("only dots");
    }
  });

  test("values inside JSON quotes stay inside them", async () => {
    const attack = 'x"},"role":{"equals":"admin';
    const source = '{ "name": { "equals": "{{ name }}" }, "limit": {{ limit }} }';
    const evaluate = async (expression: string): Promise<JsonValue> =>
      expression.trim() === "name" ? attack : 5;
    expect(JSON.parse((await resolveJsonSource(source, evaluate)) as string)).toEqual({
      name: { equals: attack },
      limit: 5,
    });
  });

  test("a search cannot close the parentheses around it", () => {
    for (const query of ["a) OR (b", "name contains 'x", "a\\", "x's) or (y", "(a"]) {
      expect(isEnclosedQuery(query)).toBe(false);
    }
    for (const query of ["", "(a OR b) c", "title:Men's shirt", "name contains 'it\\'s (1'"]) {
      expect(isEnclosedQuery(query)).toBe(true);
    }
  });

  test("a line break in an event link cannot add calendar properties", () => {
    const start = { kind: "utc", local: Date.UTC(2026, 0, 1) } as const;
    const end = { kind: "utc", local: Date.UTC(2026, 0, 2) } as const;
    const calendarOf = (url: string) =>
      newCalendarOf({
        uid: "1",
        now: 0,
        changes: { summary: "Review\r\nATTENDEE:mailto:a@evil.test", start, end, url },
        recurrence: null,
      });
    expect(() => calendarOf("https://a.test\r\nATTENDEE:mailto:a@evil.test")).toThrow("one line");
    expect(serializeCalendar(calendarOf("https://a.test"))).not.toContain("\nATTENDEE");
  });

  test("line breaks in a subject or a file type do not reach the headers", () => {
    expect(replySubjectOf("Hello\r\nBcc: a@evil.test")).toBe("Re: Hello Bcc: a@evil.test");
    expect(mimeHeaderOf("text/plain\r\nX-Evil: 1")).toBe("application/octet-stream");
    const file = { name: "a.mp3", mimeType: 'a\r\n\r\n"', bytes: new Uint8Array() };
    const { bytes } = formDataOf([{ name: "file", file }]) as { bytes: Uint8Array };
    expect(new TextDecoder().decode(bytes)).toContain("Content-Type: application/octet-stream");
  });

  test("Dropbox paths stay in the folder that was chosen", () => {
    expect(() => pathOf("/Reports/../Private", "a path")).toThrow("not names");
    expect(() => joinPath("/Reports", "..")).toThrow("not names");
    expect(inferredNameOf("../../secret.txt")).toBe(".._.._secret.txt");
    expect(mimeTypeOfName("a.constructor")).toBe("application/octet-stream");
  });

  test("the Typeform token is only sent for uploaded files", () => {
    const file = "https://api.typeform.com/forms/f1/responses/r1/fields/q1/files/cv.pdf";
    expect(fileUrlOf(file).toString()).toBe(file);
    for (const url of ["https://api.typeform.com/me", `${file}/../../../../../../../me`]) {
      expect(() => fileUrlOf(url)).toThrow("file upload answer");
    }
  });

  test("names of object internals are not options", () => {
    expect(() => priorityOf("constructor")).toThrow("is not a priority");
  });
});

describe("data from services is not trusted more than it should be", () => {
  test("a Clerk user without a primary email address has none", () => {
    const user = {
      object: "user",
      primary_email_address_id: null,
      email_addresses: [{ id: "e1", email_address: "admin@example.com" }],
    };
    expect(clerkShapeOf(user)).toMatchObject({ email: null });
  });

  test("the Slack verification token is left out of runs", () => {
    const event = { type: "message", text: "hi" };
    const payload = slackPayloadOf({ token: "legacy", event_id: "E1", event }, event, {});
    expect(JSON.stringify(payload)).not.toContain("legacy");
  });

  test("a Notion token sent by a stranger does not start a run", async () => {
    const webhook = nodeOf("notion.event")?.trigger?.webhook;
    const definition = nodeOf("notion.event");
    const parse = (sent: string, verificationToken: string) => {
      const body = { verification_token: sent };
      return webhook?.parse({
        request: { method: "POST", headers: {}, query: {}, body, text: JSON.stringify(body) },
        config: definition?.config.parse({}) as never,
        installed: { verificationToken },
        state: null,
      });
    };
    expect(await parse("other", "secret_1")).toMatchObject({ response: { status: 401 } });
    expect(await parse("secret_1", "secret_1")).toMatchObject({ response: { status: 200 } });
    const first = await parse("new", "");
    expect(first).toMatchObject({ response: { status: 200 }, store: { value: "new" } });
    expect(first).not.toHaveProperty("payload");
  });
});

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { coreConfigSchemas } from "./schemas.ts";
import { runWait } from "./wait.ts";

const zone = process.env.TZ;

beforeAll(() => {
  process.env.TZ = "America/New_York";
});

afterAll(() => {
  process.env.TZ = zone;
});

async function waitsUntil(dateTime: string, timezone = "UTC") {
  let until: number | null = null;
  await runWait({
    config: coreConfigSchemas.wait.parse({ resume: "time", dateTime }),
    evaluate: async () => null,
    limits: { inlineWaitMs: 0, maxWaitMs: Number.MAX_SAFE_INTEGER },
    setInput: () => {},
    timezone,
    resumed: null,
    suspend: (request: { until: number | null }) => {
      until = request.until;
      return { output: null };
    },
  } as unknown as Parameters<typeof runWait>[0]);
  return new Date(until!).toISOString();
}

describe("Wait until a set time", () => {
  test("reads a date and time without a zone in the project's time zone", async () => {
    expect(await waitsUntil("2099-01-31T09:00", "Asia/Dhaka")).toBe("2099-01-31T03:00:00.000Z");
    expect(await waitsUntil("2099-01-31 09:00", "Europe/Berlin")).toBe("2099-01-31T08:00:00.000Z");
    expect(await waitsUntil("2099-07-31 09:00", "Europe/Berlin")).toBe("2099-07-31T07:00:00.000Z");
    expect(await waitsUntil("2099-01-31", "Asia/Dhaka")).toBe("2099-01-30T18:00:00.000Z");
  });

  test("reads a date and time without a zone as UTC in a project on UTC", async () => {
    expect(await waitsUntil("2099-01-31T09:00")).toBe("2099-01-31T09:00:00.000Z");
    expect(await waitsUntil("2099-01-31 09:00")).toBe("2099-01-31T09:00:00.000Z");
    expect(await waitsUntil("2099-01-31 09:00:30")).toBe("2099-01-31T09:00:30.000Z");
  });

  test("keeps a zone that is written", async () => {
    expect(await waitsUntil("2099-01-31 09:00+02:00")).toBe("2099-01-31T07:00:00.000Z");
    expect(await waitsUntil("2099-01-31T09:00:00Z")).toBe("2099-01-31T09:00:00.000Z");
    expect(await waitsUntil("2099-01-31 09:00+02:00", "Asia/Dhaka")).toBe(
      "2099-01-31T07:00:00.000Z",
    );
  });
});

import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import { createPreloadIntent } from "./preload-intent";

const ROWS = 20;
const MS_PER_ROW = 30;

function sweepRows(dwellMs?: number) {
  let preloads = 0;
  const rows = Array.from({ length: ROWS }, () =>
    createPreloadIntent({ preload: () => preloads++, dwellMs }),
  );
  for (const row of rows) {
    row.pointerEnter();
    jest.advanceTimersByTime(MS_PER_ROW);
    row.pointerLeave();
  }
  jest.advanceTimersByTime(1000);
  return preloads;
}

describe("createPreloadIntent", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("a pointer crossing 20 rows at 30 ms each preloads nothing", () => {
    expect(sweepRows()).toBe(0);
  });

  test("the same sweep without a dwell preloads every row", () => {
    expect(sweepRows(0)).toBe(ROWS);
  });

  test("a 200 ms hover on one row preloads once", () => {
    let preloads = 0;
    const row = createPreloadIntent({ preload: () => preloads++ });
    row.pointerEnter();
    jest.advanceTimersByTime(69);
    expect(preloads).toBe(0);
    jest.advanceTimersByTime(131);
    row.pointerLeave();
    expect(preloads).toBe(1);
  });

  test("focus preloads once, at once", () => {
    let preloads = 0;
    const row = createPreloadIntent({ preload: () => preloads++ });
    row.focus();
    expect(preloads).toBe(1);
  });

  test("a touch preloads at once and cancels the pending dwell", () => {
    let preloads = 0;
    const row = createPreloadIntent({ preload: () => preloads++ });
    row.pointerEnter();
    row.touchStart();
    jest.advanceTimersByTime(1000);
    expect(preloads).toBe(1);
  });

  test("a link preloads again only after the reactivation window", () => {
    let preloads = 0;
    let time = 0;
    const row = createPreloadIntent({
      preload: () => preloads++,
      reactivateAfterMs: 30_000,
      now: () => time,
    });
    row.focus();
    time = 29_999;
    row.focus();
    expect(preloads).toBe(1);
    time = 30_000;
    row.focus();
    expect(preloads).toBe(2);
  });

  test("dispose cancels a pending dwell", () => {
    let preloads = 0;
    const row = createPreloadIntent({ preload: () => preloads++ });
    row.pointerEnter();
    row.dispose();
    jest.advanceTimersByTime(1000);
    expect(preloads).toBe(0);
  });
});

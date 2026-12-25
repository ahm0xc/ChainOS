import { describe, expect, jest, test } from "bun:test";

import { createSandbox, idleSandboxCount } from "./sandbox.ts";

const open = (timeoutMs = 2000, memoryBytes = 32 * 1024 * 1024) =>
  createSandbox({ memoryBytes, timeoutMs, today: "2026-03-02" });

async function ticksDuring(work: () => Promise<unknown>) {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  try {
    await work();
  } finally {
    clearInterval(timer);
  }
  return ticks;
}

// A single built-in call that never checks the time, long enough to outlast the kill limit.
const uninterruptible = "return Array.prototype.indexOf.call({ length: 5e8 }, 1)";

describe("sandbox", () => {
  test("values go in and come back unchanged", async () => {
    const sandbox = await open();
    const value = { text: 'a "quoted" \\ line\n£ 🎉', list: [1, 2.5, null, true], deep: { a: {} } };
    sandbox.setGlobal("trigger", value);
    sandbox.setGlobal("nodes", { first: 1 });
    sandbox.setNodeOutput("second", value);
    expect(await sandbox.evaluate("trigger")).toEqual(value);
    expect(await sandbox.evaluate("nodes")).toEqual({ first: 1, second: value });
    expect(await sandbox.evaluate("undefined")).toBeNull();
    expect(await sandbox.runCode("await null; return [today(), trigger.list]")).toEqual([
      "2026-03-02",
      value.list,
    ]);
    sandbox.dispose();
  });

  test("errors keep their name and message", async () => {
    const sandbox = await open();
    await expect(sandbox.runCode('throw new Error("bad input")')).rejects.toThrow(/^bad input$/);
    await expect(sandbox.runCode('throw new TypeError("no")')).rejects.toThrow(/^TypeError: no$/);
    await expect(sandbox.evaluate("missing.value")).rejects.toThrow(
      /^\{\{ missing\.value \}\} failed: ReferenceError: /,
    );
    sandbox.dispose();
  });

  test.each(["evaluate", "runCode"] as const)(
    "%s stops a busy loop while the main thread keeps running",
    async (method) => {
      const sandbox = await open(300);
      sandbox.setGlobal("trigger", 7);
      const script = method === "evaluate" ? "(() => { for (;;) {} })()" : "for (;;) {}";
      const started = Date.now();
      const ticks = await ticksDuring(async () =>
        expect(sandbox[method](script)).rejects.toThrow("ran longer than 0.3 seconds"),
      );
      expect(Date.now() - started).toBeLessThan(1200);
      expect(ticks).toBeGreaterThan(10);
      expect(await sandbox.evaluate("trigger")).toBe(7);
      sandbox.dispose();
    },
  );

  test("a call that never checks the time ends the thread and a new one takes over", async () => {
    const sandbox = await open(100);
    sandbox.setGlobal("nodes", {});
    sandbox.setNodeOutput("kept", 5);
    expect(await sandbox.evaluate("nodes.kept")).toBe(5);
    const ticks = await ticksDuring(
      async () =>
        await expect(sandbox.runCode(uninterruptible)).rejects.toThrow(
          "ran longer than 0.1 seconds",
        ),
    );
    expect(ticks).toBeGreaterThan(10);
    expect(await sandbox.runCode("return [nodes.kept, today()]")).toEqual([5, "2026-03-02"]);
    sandbox.dispose();
  }, 20_000);

  test("the memory limit applies and a value that does not fit is reported", async () => {
    const sandbox = await open(5000, 4 * 1024 * 1024);
    await expect(
      sandbox.runCode('const rows = []; for (;;) rows.push("x".repeat(65536) + rows.length)'),
    ).rejects.toThrow("more memory");
    sandbox.setGlobal("trigger", "x".repeat(32 * 1024 * 1024));
    expect(await sandbox.evaluate("1")).toBe(1);
    await expect(sandbox.evaluate("trigger.length")).rejects.toThrow("more memory");
    await expect(sandbox.evaluate("trigger.length")).rejects.toThrow("more memory");
    sandbox.setGlobal("trigger", "small");
    expect(await sandbox.evaluate("trigger")).toBe("small");
    sandbox.dispose();
  });

  test("node outputs that together exceed the memory limit can be read one at a time", async () => {
    const sandbox = await open(5000);
    sandbox.setGlobal("nodes", {});
    for (let index = 0; index < 30; index++) {
      sandbox.setNodeOutput(`big_${index}`, "x".repeat(2 * 1024 * 1024));
    }
    expect(await sandbox.evaluate("nodes.big_29.length")).toBe(2 * 1024 * 1024);
    expect(await sandbox.evaluate("Object.keys(nodes).length")).toBe(30);
    sandbox.dispose();
  });

  test("a value a script may have changed is reported as touched until it is set again", async () => {
    const sandbox = await open();
    sandbox.setGlobal("trigger", { list: [2, 1] });
    sandbox.setGlobal("nodes", { a: { list: [2, 1] }, b: 1 });
    await sandbox.evaluate("1");
    expect(sandbox.isTouched("nodes", "a")).toBe(false);
    await sandbox.runCode("const all = nodes; all.a.list.sort(); return null");
    expect(sandbox.isTouched("nodes", "a")).toBe(true);
    expect(sandbox.isTouched("nodes", "b")).toBe(false);
    expect(sandbox.isTouched("trigger")).toBe(false);
    expect(await sandbox.evaluate("nodes.a.list")).toEqual([1, 2]);
    await sandbox.runCode("nodes.b = 5; trigger = 7");
    expect(sandbox.isTouched("nodes", "b")).toBe(true);
    expect(sandbox.isTouched("trigger")).toBe(true);
    expect(await sandbox.evaluate("[nodes.b, trigger]")).toEqual([5, 7]);
    sandbox.setNodeOutput("a", 3);
    expect(sandbox.isTouched("nodes", "a")).toBe(false);
    expect(await sandbox.evaluate("nodes.a")).toBe(3);
    await sandbox.runCode("nodes = { c: 1 }");
    expect(sandbox.isTouched("nodes", "a")).toBe(true);
    sandbox.dispose();
  });

  test("sandboxes do not see each other, also when a thread is reused", async () => {
    const first = await open();
    await first.runCode("globalThis.leak = 1");
    first.dispose();
    await Bun.sleep(50);
    const second = await open();
    expect(await second.evaluate("typeof leak")).toBe("undefined");
    second.dispose();
  });

  test("a thread is kept for reuse and ends once it has been idle for a minute", async () => {
    // Threads left idle by earlier tests have real timers, which fake time cannot expire.
    const drained = [];
    while (idleSandboxCount() > 0) drained.push(await open());
    jest.useFakeTimers();
    try {
      const sandbox = await open();
      const before = idleSandboxCount();
      sandbox.dispose();
      while (idleSandboxCount() === before) await new Promise((resolve) => setImmediate(resolve));
      jest.advanceTimersByTime(59_000);
      expect(idleSandboxCount()).toBeGreaterThan(0);
      jest.advanceTimersByTime(2_000);
      expect(idleSandboxCount()).toBe(0);
      const next = await open();
      expect(await next.evaluate("1 + 1")).toBe(2);
      next.dispose();
    } finally {
      jest.useRealTimers();
      for (const sandbox of drained) sandbox.dispose();
    }
  });

  test("dispose stops a script that is still running", async () => {
    const sandbox = await open(10_000);
    const running = sandbox.runCode("for (;;) {}");
    const queued = sandbox.evaluate("1");
    const outcomes = Promise.allSettled([running, queued]);
    await Bun.sleep(100);
    const started = Date.now();
    sandbox.dispose();
    expect((await outcomes).map((outcome) => outcome.status)).toEqual(["rejected", "rejected"]);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative } from "node:path";
import { gzipSync } from "node:zlib";

const runs = Number(process.env.BENCH_RUNS);
const pageRuns = Number(process.env.BENCH_PAGE_RUNS);
const chrome = process.env.BENCH_CHROME ?? "";
const apps = {
  docs: {
    base: "/docs",
    pages:
      "general/getting-started/introduction/,self-hosted/installation/,general/plugins/github/",
    nav: "general/getting-started/introduction/,general/getting-started/concepts/",
  },
  landing: { base: "", pages: ",changelog,privacy", nav: ",changelog" },
};
const appName = (process.env.BENCH_APP ?? "docs") as keyof typeof apps;
const app = apps[appName];
const base = (process.env.SITE_BASE ?? app.base).replace(/\/$/, "");
const wantedPages = (process.env.SITE_PAGES ?? app.pages).split(",");
const [navFrom, navTo] = (process.env.SITE_NAV ?? app.nav).split(",");

const targets = process.env
  .BENCH_TARGETS!.split("\n")
  .filter(Boolean)
  .map((line, i) => {
    const [label, dir] = line.split("\t");
    return {
      label,
      repo: dir,
      cwd: join(dir, "apps", appName),
      devPort: 4750 + i,
      sitePort: 4770 + i,
    };
  });

type Target = (typeof targets)[number];

const cacheDirs = [
  "dist",
  ".output",
  ".vercel",
  ".astro",
  ".hamur",
  "node_modules/.astro",
  "node_modules/.vite",
  "node_modules/.cache",
];
const outDirs = [".output/public", "dist"];

const log = (text: string) => process.stderr.write(`${text}\n`);
const print = (text: string) => process.stdout.write(`${text}\n`);

const children = new Set<{ pid: number }>();
const tempDirs = new Set<string>();
const devPorts = new Set<number>();

const listeners = (port: number) =>
  Bun.spawnSync(["lsof", "-ti", `tcp:${port}`, "-sTCP:LISTEN"])
    .stdout.toString()
    .split("\n")
    .filter(Boolean)
    .map(Number)
    .filter((pid) => pid !== process.pid);

const freePort = (port: number) => {
  for (const pid of listeners(port)) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  }
};

const killTree = (pid: number) => {
  const descendants = Bun.spawnSync(["pgrep", "-P", String(pid)])
    .stdout.toString()
    .split("\n")
    .filter(Boolean)
    .map(Number);
  for (const child of descendants) killTree(child);
  try {
    process.kill(pid, "SIGKILL");
  } catch {}
};

const removeDir = (dir: string) => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {}
};

const shutdown = () => {
  for (const child of children) killTree(child.pid);
  for (const port of devPorts) freePort(port);
  for (const dir of tempDirs) removeDir(dir);
};

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    shutdown();
    process.exit(130);
  });
}
process.on("exit", shutdown);

const median = (values: number[]) => {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return Number.NaN;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

const run = async (cmd: string[], cwd: string) => {
  const start = performance.now();
  const proc = Bun.spawn(cmd, { cwd, stdout: "ignore", stderr: "pipe" });
  children.add(proc);
  const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
  children.delete(proc);
  if (code !== 0) throw new Error(`${cmd.join(" ")} failed in ${cwd}\n${stderr.slice(-2000)}`);
  return {
    ms: performance.now() - start,
    rssMb: (proc.resourceUsage()?.maxRSS ?? 0) / 1024 / 1024,
  };
};

const walk = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );

const outputDir = (target: Target) =>
  outDirs.map((dir) => join(target.cwd, dir)).find((dir) => existsSync(dir));

const measureDeps = (target: Target) => {
  const modules = join(target.repo, "node_modules");
  const names = new Set(
    walk(modules)
      .filter((file) => file.endsWith("/package.json"))
      .map((file) => file.split("node_modules/").pop()!.replace("/package.json", ""))
      .filter((name) => name.split("/").length === (name.startsWith("@") ? 2 : 1)),
  );
  const sizeKb = Number(Bun.spawnSync(["du", "-sk", modules]).stdout.toString().split("\t")[0]);
  return { packages: names.size, nodeModulesMb: sizeKb / 1024 };
};

const measureOutput = (target: Target) => {
  const dir = outputDir(target);
  if (!dir) throw new Error(`No build output found in ${target.cwd}`);
  let files = 0;
  let gzip = 0;
  let jsGzip = 0;
  let cssGzip = 0;
  let htmlGzip = 0;
  for (const file of walk(dir)) {
    const ext = extname(file);
    const size = [".woff2", ".png", ".jpg", ".webp"].includes(ext)
      ? statSync(file).size
      : gzipSync(readFileSync(file)).length;
    files += 1;
    gzip += size;
    const built = !existsSync(join(target.cwd, "public", relative(dir, file)));
    if (ext === ".js" && built) jsGzip += size;
    if (ext === ".css" && built) cssGzip += size;
    if (ext === ".html") htmlGzip += size;
  }
  return {
    files,
    gzipKb: gzip / 1024,
    jsGzipKb: jsGzip / 1024,
    cssGzipKb: cssGzip / 1024,
    htmlGzipKb: htmlGzip / 1024,
  };
};

const measureDev = async (target: Target, firstPage: string) => {
  const url = `http://localhost:${target.devPort}${base}/${firstPage}`;
  const times = [];
  devPorts.add(target.devPort);
  for (let i = 0; i < 4; i++) {
    freePort(target.devPort);
    await Bun.sleep(400);
    const start = performance.now();
    const proc = Bun.spawn(["bun", "run", "dev", "--port", String(target.devPort)], {
      cwd: target.cwd,
      stdout: "ignore",
      stderr: "ignore",
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    });
    children.add(proc);
    let ok = false;
    while (performance.now() - start < 60000) {
      try {
        const res = await fetch(url);
        if (res.ok && (await res.text()).includes("</html>")) {
          ok = true;
          break;
        }
      } catch {}
      await Bun.sleep(10);
    }
    const ms = performance.now() - start;
    killTree(proc.pid);
    await proc.exited;
    children.delete(proc);
    freePort(target.devPort);
    if (!ok) return Number.NaN;
    if (i > 0) times.push(ms);
  }
  return median(times);
};

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".xml": "application/xml",
  ".woff2": "font/woff2",
};

const isSinglePage = (dir: string) =>
  existsSync(join(dir, "index.html")) && !existsSync(join(dir, "404.html"));

const hasPage = (dir: string, page: string) =>
  existsSync(join(dir, page, "index.html")) || isSinglePage(dir);

const resolveFile = (dir: string, rel: string) => {
  const direct = join(dir, rel);
  if (existsSync(direct) && statSync(direct).isFile()) return direct;
  const index = join(direct, "index.html");
  if (existsSync(index)) return index;
  return isSinglePage(dir) && !extname(rel) ? join(dir, "index.html") : null;
};

const serve = (dir: string, port: number) => {
  const cache = new Map<string, { body: Uint8Array; headers: Record<string, string> }>();
  return Bun.serve({
    port,
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      if (!path.startsWith(`${base}/`)) return new Response("not found", { status: 404 });
      const rel = path.slice(base.length + 1);
      const file = resolveFile(dir, rel);
      if (!file) return new Response("not found", { status: 404 });
      let hit = cache.get(file);
      if (!hit) {
        const ext = extname(file);
        const raw = new Uint8Array(await Bun.file(file).arrayBuffer());
        const compress = ext !== ".woff2";
        hit = {
          body: compress ? gzipSync(raw, { level: 9 }) : raw,
          headers: {
            "content-type": contentTypes[ext] ?? "application/octet-stream",
            "cache-control": ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable",
            ...(compress ? { "content-encoding": "gzip" } : {}),
          },
        };
        cache.set(file, hit);
      }
      return new Response(hit.body as BodyInit, { headers: hit.headers });
    },
  });
};

const profiles = {
  desktop: {
    cpu: 1,
    network: null,
    viewport: { width: 1350, height: 940, mobile: false, deviceScaleFactor: 1 },
  },
  mobile: {
    cpu: 4,
    network: {
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    },
    viewport: { width: 412, height: 823, mobile: true, deviceScaleFactor: 1.75 },
  },
};

type Profile = (typeof profiles)[keyof typeof profiles];

type CdpResult = { result?: { value?: unknown } };
type CdpMessage = {
  id?: number;
  method?: string;
  result?: CdpResult;
  error?: CdpResult;
  params: { requestId: string; type: string; encodedDataLength: number; request: { url: string } };
};

let debugPort = 9500;

const launch = async () => {
  const port = debugPort++;
  const profile = mkdtempSync(join(tmpdir(), "bench-chrome-"));
  tempDirs.add(profile);
  const proc = Bun.spawn(
    [
      chrome,
      ...(chrome.includes("headless-shell") ? [] : ["--headless=new"]),
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--disable-extensions",
      "--disable-background-networking",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  children.add(proc);
  let page;
  for (let i = 0; i < 400 && !page; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      page = list.find((t: { type: string }) => t.type === "page");
    } catch {}
    if (!page) await Bun.sleep(25);
  }
  if (!page) throw new Error(`Chrome did not start: ${chrome}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve) => (ws.onopen = resolve));
  let id = 0;
  const pending = new Map<number, (value: CdpResult) => void>();
  const listeners = new Set<(msg: CdpMessage) => void>();
  ws.onmessage = (event) => {
    const msg: CdpMessage = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)!(msg.result ?? msg.error ?? {});
      pending.delete(msg.id);
    } else for (const listener of listeners) listener(msg);
  };
  const send = (method: string, params: object = {}) =>
    new Promise<CdpResult>((resolve) => {
      pending.set(++id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async <T = string>(expression: string) =>
    (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result
      ?.value as T;
  const close = async () => {
    ws.close();
    killTree(proc.pid);
    await proc.exited;
    children.delete(proc);
    removeDir(profile);
    tempDirs.delete(profile);
  };
  return { send, evaluate, listeners, close };
};

const observers = `
  window.__bench = { lcp: 0, cls: 0, tbt: 0 };
  new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__bench.lcp = e.startTime; })
    .observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__bench.cls += e.value; })
    .observe({ type: "layout-shift", buffered: true });
  new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__bench.tbt += Math.max(0, e.duration - 50); })
    .observe({ type: "longtask", buffered: true });
`;

const collect = `(() => {
  const nav = performance.getEntriesByType("navigation")[0];
  const fcp = performance.getEntriesByName("first-contentful-paint")[0];
  return JSON.stringify({ load: nav.loadEventEnd, fcp: fcp ? fcp.startTime : 0, lcp: window.__bench.lcp, cls: window.__bench.cls, tbt: window.__bench.tbt });
})()`;

const open = async (url: string, profile: Profile) => {
  const browser = await launch();
  const { send } = browser;
  await send("Page.enable");
  await send("Network.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", profile.viewport);
  if (profile.cpu > 1) await send("Emulation.setCPUThrottlingRate", { rate: profile.cpu });
  if (profile.network)
    await send("Network.emulateNetworkConditions", { offline: false, ...profile.network });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: observers });

  const requests = new Map<string, { type: string; bytes: number }>();
  let inflight = 0;
  let lastActivity = performance.now();
  let loaded = () => {};
  const loadEvent = new Promise<void>((resolve) => (loaded = resolve));
  browser.listeners.add((msg) => {
    if (msg.method === "Page.loadEventFired") loaded();
    if (msg.method === "Network.requestWillBeSent" && !msg.params.request.url.startsWith("data:")) {
      requests.set(msg.params.requestId, { type: msg.params.type, bytes: 0 });
      inflight += 1;
      lastActivity = performance.now();
    }
    if (msg.method === "Network.loadingFinished" && requests.has(msg.params.requestId)) {
      requests.get(msg.params.requestId)!.bytes = msg.params.encodedDataLength;
      inflight -= 1;
      lastActivity = performance.now();
    }
    if (msg.method === "Network.loadingFailed" && requests.has(msg.params.requestId)) {
      inflight -= 1;
      lastActivity = performance.now();
    }
  });
  const idle = async (quietMs: number) => {
    const start = performance.now();
    while (
      (inflight > 0 || performance.now() - lastActivity < quietMs) &&
      performance.now() - start < 30000
    )
      await Bun.sleep(50);
  };
  const totals = () => {
    const all = [...requests.values()];
    return {
      requests: all.length,
      kb: all.reduce((a, b) => a + b.bytes, 0) / 1024,
      jsKb: all.filter((r) => r.type === "Script").reduce((a, b) => a + b.bytes, 0) / 1024,
    };
  };
  await send("Page.navigate", { url });
  await loadEvent;
  await idle(1500);
  return { browser, idle, totals };
};

const loadPage = async (url: string, profile: Profile) => {
  const { browser, totals } = await open(url, profile);
  const metrics: Record<string, number> = JSON.parse(await browser.evaluate(collect));
  await browser.close();
  return { ...metrics, ...totals() };
};

const clickThrough = async (origin: string, profile: Profile) => {
  const { browser, idle, totals } = await open(`${origin}${base}/${navFrom}`, profile);
  const before = totals();
  const point = JSON.parse(
    await browser.evaluate(`(() => {
      const link = [...document.querySelectorAll('a[href$="${base}/${navTo}"]')].find((a) => a.getClientRects().length);
      if (!link) return "null";
      link.scrollIntoView({ block: "center", behavior: "instant" });
      const r = link.getBoundingClientRect();
      window.__navFrom = document.title;
      return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
    })()`),
  );
  if (!point) {
    await browser.close();
    return { ms: Number.NaN, kb: Number.NaN };
  }
  await browser.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
  await Bun.sleep(profile.network ? 400 : 150);
  const arrived = `(() => {
    if (!location.pathname.endsWith("/${navTo}")) return false;
    if (window.__navFrom === undefined) return performance.getEntriesByName("first-contentful-paint").length > 0;
    return document.title !== window.__navFrom;
  })()`;
  const start = performance.now();
  await browser.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  await browser.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: point.x,
    y: point.y,
    button: "left",
    clickCount: 1,
  });
  let ms = Number.NaN;
  while (performance.now() - start < 15000) {
    if (await browser.evaluate<boolean>(arrived)) {
      ms = performance.now() - start;
      break;
    }
    await Bun.sleep(4);
  }
  await idle(1000);
  const kb = totals().kb - before.kb;
  await browser.close();
  return { ms, kb };
};

const measurePages = async (target: Target) => {
  const dir = outputDir(target)!;
  const pages = wantedPages.filter((page) => hasPage(dir, page));
  if (!pages.length) return null;
  const server = serve(dir, target.sitePort);
  const origin = `http://localhost:${target.sitePort}`;
  const perProfile: Record<string, Record<string, number>> = {};
  for (const [name, profile] of Object.entries(profiles)) {
    const perPage = [];
    for (const page of pages) {
      const rows: Record<string, number>[] = [];
      for (let i = 0; i < pageRuns; i++)
        rows.push(await loadPage(`${origin}${base}/${page}`, profile));
      perPage.push(
        Object.fromEntries(
          Object.keys(rows[0]).map((key) => [key, median(rows.map((row) => row[key]))]),
        ),
      );
    }
    const canNavigate = [navFrom, navTo].every((page) => hasPage(dir, page));
    const clicks = [];
    for (let i = 0; canNavigate && i < pageRuns; i++)
      clicks.push(await clickThrough(origin, profile));
    perProfile[name] = {
      kb: mean(perPage.map((p) => p.kb)),
      jsKb: mean(perPage.map((p) => p.jsKb)),
      requests: mean(perPage.map((p) => p.requests)),
      fcp: mean(perPage.map((p) => p.fcp)),
      lcp: mean(perPage.map((p) => p.lcp)),
      load: mean(perPage.map((p) => p.load)),
      tbt: Math.max(...perPage.map((p) => p.tbt)),
      cls: Math.max(...perPage.map((p) => p.cls)),
      clickMs: median(clicks.map((c) => c.ms)),
      clickKb: median(clicks.map((c) => c.kb)),
    };
  }
  server.stop(true);
  return { pages, mobile: perProfile.mobile, desktop: perProfile.desktop };
};

const clean = (target: Target) => {
  for (const dir of cacheDirs) rmSync(join(target.cwd, dir), { recursive: true, force: true });
};

const timings = targets.map(() => ({
  cold: [] as number[],
  warm: [] as number[],
  rss: [] as number[],
  check: [] as number[],
}));
for (let round = 0; round < runs; round++) {
  log(`Build round ${round + 1}/${runs}`);
  for (const [i, target] of targets.entries()) {
    clean(target);
    const cold = await run(["bun", "run", "build"], target.cwd);
    const warm = await run(["bun", "run", "build"], target.cwd);
    timings[i].cold.push(cold.ms);
    timings[i].rss.push(cold.rssMb);
    timings[i].warm.push(warm.ms);
    if (round < 3) {
      try {
        timings[i].check.push((await run(["bun", "run", "check-types"], target.cwd)).ms);
      } catch {
        timings[i].check.push(Number.NaN);
      }
    }
  }
}

const measure = async (target: Target, i: number) => {
  log(`Measuring ${target.label}`);
  const output = measureOutput(target);
  const firstPage = wantedPages.find((page) => hasPage(outputDir(target)!, page)) ?? "";
  return {
    label: target.label,
    deps: measureDeps(target),
    coldBuildMs: median(timings[i].cold),
    warmBuildMs: median(timings[i].warm),
    buildMemoryMb: median(timings[i].rss),
    typeCheckMs: median(timings[i].check),
    devFirstPageMs: await measureDev(target, firstPage),
    output,
    pages: chrome ? await measurePages(target) : null,
  };
};

type Result = Awaited<ReturnType<typeof measure>>;
const results: Result[] = [];
for (const [i, target] of targets.entries()) results.push(await measure(target, i));

const number = (value: number | undefined, digits = 0) =>
  value === undefined || !Number.isFinite(value)
    ? "n/a"
    : value.toLocaleString("en-US", {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });

const rows: [string, (r: Result) => string][] = [
  ["Cold build (ms)", (r) => number(r.coldBuildMs)],
  ["Warm build (ms)", (r) => number(r.warmBuildMs)],
  ["Type check (ms)", (r) => number(r.typeCheckMs)],
  ["Dev server to first page (ms)", (r) => number(r.devFirstPageMs)],
  ["Peak build memory (MB)", (r) => number(r.buildMemoryMb)],
  ["Installed packages", (r) => number(r.deps.packages)],
  ["node_modules (MB)", (r) => number(r.deps.nodeModulesMb)],
  ["Output files", (r) => number(r.output.files)],
  ["Output size, gzip (kB)", (r) => number(r.output.gzipKb)],
  ["Output JavaScript, gzip (kB)", (r) => number(r.output.jsGzipKb)],
  ["Output CSS, gzip (kB)", (r) => number(r.output.cssGzipKb, 1)],
  ["Output HTML, gzip (kB)", (r) => number(r.output.htmlGzipKb, 1)],
  ["Page transfer, first visit (kB)", (r) => number(r.pages?.mobile.kb, 1)],
  ["Page JavaScript, first visit (kB)", (r) => number(r.pages?.mobile.jsKb, 1)],
  ["Page requests", (r) => number(r.pages?.mobile.requests, 1)],
  ["Mobile first contentful paint (ms)", (r) => number(r.pages?.mobile.fcp)],
  ["Mobile largest contentful paint (ms)", (r) => number(r.pages?.mobile.lcp)],
  ["Mobile page fully loaded (ms)", (r) => number(r.pages?.mobile.load)],
  ["Mobile total blocking time (ms)", (r) => number(r.pages?.mobile.tbt)],
  ["Mobile click to next page (ms)", (r) => number(r.pages?.mobile.clickMs)],
  ["Desktop largest contentful paint (ms)", (r) => number(r.pages?.desktop.lcp)],
  ["Desktop click to next page (ms)", (r) => number(r.pages?.desktop.clickMs)],
  ["Next page transfer (kB)", (r) => number(r.pages?.mobile.clickKb, 1)],
  ["Worst layout shift, mobile", (r) => number(r.pages?.mobile.cls, 3)],
  ["Worst layout shift, desktop", (r) => number(r.pages?.desktop.cls, 3)],
];

const table = [
  ["Metric", ...results.map((r) => r.label)],
  ...rows.map(([name, read]) => [name, ...results.map(read)]),
];
const widths = table[0].map((_, col) => Math.max(...table.map((row) => row[col].length)));
const line = (row: string[]) =>
  `| ${row.map((cell, col) => (col ? cell.padStart(widths[col]) : cell.padEnd(widths[col]))).join(" | ")} |`;
print(line(table[0]));
print(`| ${widths.map((w, col) => (col ? `${"-".repeat(w - 1)}:` : "-".repeat(w))).join(" | ")} |`);
for (const row of table.slice(1)) print(line(row));
print("");
print(
  `Lower is better on every row. Medians of ${runs} build rounds and ${pageRuns} loads per page.`,
);
if (results[0].pages) {
  print(
    `Page rows average ${results[0].pages.pages.length} pages; mobile is slow 4G with a 4x CPU slowdown, served from a local gzip server.`,
  );
} else {
  print("Page rows were skipped (no Chrome, or none of the pages exist in the build).");
}

if (process.env.BENCH_JSON)
  writeFileSync(process.env.BENCH_JSON, JSON.stringify({ runs, pageRuns, results }, null, 2));

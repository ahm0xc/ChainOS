const configFile = `${import.meta.dir}/../.vercel/output/config.json`;

interface Route {
  handle?: string;
  [key: string]: unknown;
}

export async function serveAtRoot(base: string) {
  const file = Bun.file(configFile);
  if (!(await file.exists())) return;
  const config = (await file.json()) as { routes: Route[] };
  const prefix = base.replace(/^\/|\/$/g, "");
  const rewrite = { src: `^/(?!${prefix}(?:/|$))(.*)$`, dest: `/${prefix}/$1`, check: true };
  if (config.routes.some((route) => route.src === rewrite.src)) return;
  const notFound = { status: 404, src: ".*", dest: "/404.html" };
  const at = config.routes.findIndex((route) => route.handle === "filesystem");
  if (at === -1) throw new Error(`${configFile} has no filesystem phase`);
  config.routes.splice(at + 1, 0, rewrite);
  config.routes.push({ handle: "error" }, notFound);
  await Bun.write(configFile, `${JSON.stringify(config, null, 2)}\n`);
}

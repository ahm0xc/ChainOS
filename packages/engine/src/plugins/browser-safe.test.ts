import { expect, test } from "bun:test";
import { join } from "node:path";

test("the plugin registry and every sample in it work without the globals only a server has", () => {
  const registry = join(import.meta.dir, "registry.ts");
  const script = `
    delete globalThis.Buffer;
    const { nodeDefinitions, sampleOutputOf, defaultConfigOf } = await import(${JSON.stringify(registry)});
    const failed = nodeDefinitions.filter(({ type }) => {
      try {
        const config = defaultConfigOf(type);
        for (const returnAs of ["file", "text"]) sampleOutputOf(type, { ...config, returnAs });
        return false;
      } catch {
        return true;
      }
    });
    console.log(nodeDefinitions.length > 100, failed.map(({ type }) => type).join());
  `;
  const result = Bun.spawnSync([process.execPath, "-e", script]);
  expect(result.stderr.toString()).toBe("");
  expect(result.stdout.toString().trim()).toBe("true");
});

const entry = `${import.meta.dir}/browser/docs.ts`;

export async function buildBrowserScript() {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "iife",
    minify: true,
  });
  if (!result.success) throw new AggregateError(result.logs, `could not bundle ${entry}`);
  return (await result.outputs[0]!.text()).trim();
}

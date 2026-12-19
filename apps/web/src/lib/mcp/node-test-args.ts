import type { McpScope } from "./scopes";

export type NodeTestSource = "mock" | "run";

export function nodeTestSourceOf(args: { from?: NodeTestSource; runId?: string }) {
  if (args.runId !== undefined && args.from === "mock") {
    throw new Error(
      "runId takes values from a past run, so it cannot be used with from mock. Leave out from, or set it to run.",
    );
  }
  return args.from ?? (args.runId === undefined ? "mock" : "run");
}

export function assertCanChangeTestConfig(scopes: ReadonlySet<McpScope>, config: unknown) {
  if (config === undefined || scopes.has("chainos:write")) return;
  throw new Error(
    "Testing a node with other settings needs permission to change your work (the chainos:write scope). Leave out config to test the node's saved settings.",
  );
}

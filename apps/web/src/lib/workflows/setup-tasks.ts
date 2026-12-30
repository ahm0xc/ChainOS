import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { installOf, installedPluginField, nodeOf } from "@repo/engine/registry";
import type { RegisteredInstall } from "@repo/engine/registry";

import { requirementsOfTemplateGraph, slotKindOf } from "~/lib/templates/sanitize";

type SetupGraphNode = Pick<GraphNode, "id" | "key" | "type" | "config">;

type InstalledPlugin = { id: string; plugin: string; type: string; name: string };

type Place = { nodeId: string; nodeKey: string; field: string; pair: number | null };

export type ExampleValue = {
  id: string;
  label: string;
  help: string | null;
  token: string | null;
  places: Place[];
};

export type MissingConnection = {
  id: string;
  install: RegisteredInstall;
  nodes: SetupGraphNode[];
  options: InstalledPlugin[];
};

const uniqueTokens = [/\bYOUR_[A-Z0-9_]+\b/g, /\byour-[a-z-]+\/your-[a-z-]+\b/g];

const emailTokens = [/[\w.+-]+@example\.(?:com|org|net)\b/g];

const phraseTokens = [/\bYOUR(?: [A-Z]+){1,3}\b/g];

const wholeSetting = /^your[- ][a-z]+(?:[- ][a-z]+){0,2}$/i;

const instructions =
  /^(?:EDIT ME|PLACEHOLDER|REPLACE ME)\b|\breplace this (?:line |text )?with\b|\(replace with your\b|\[(?:your|what you)\b[^\]]*\]/i;

const secretInstalls: Record<string, [plugin: string, install: string]> = {
  DISCORD_WEBHOOK_URL: ["discord", "webhook"],
  SLACK_WEBHOOK_URL: ["slack", "webhook"],
  OPENROUTER_API_KEY: ["openrouter", "api_key"],
  ELEVENLABS_API_KEY: ["elevenlabs", "api_key"],
  EXA_API_KEY: ["exa", "api_key"],
  FIRECRAWL_API_KEY: ["firecrawl", "api_key"],
};

function readableName(name: string) {
  const words = name
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\b(id|url|ai)\b/g, (word) => word.toUpperCase());
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function pairsIn(value: JsonValue | undefined) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const pair = item && typeof item === "object" && !Array.isArray(item) ? item : {};
    return {
      key: typeof pair.key === "string" ? pair.key : "",
      value: typeof pair.value === "string" ? pair.value : "",
    };
  });
}

function matchesOf(text: string, patterns: RegExp[]) {
  return new Set(patterns.flatMap((pattern) => text.match(pattern) ?? []));
}

export function exampleValuesOf(nodes: SetupGraphNode[]) {
  const found = new Map<string, ExampleValue>();

  function add(id: string, value: Omit<ExampleValue, "id" | "places">, place: Place) {
    const existing = found.get(id);
    if (existing) existing.places.push(place);
    else found.set(id, { ...value, id, places: [place] });
  }

  function inspect(text: string, label: string, help: string | null, place: Place) {
    if (instructions.test(text)) {
      const id = `${place.nodeId}:${place.field}:${place.pair}`;
      add(id, { label, help, token: null }, place);
      return;
    }
    for (const token of matchesOf(text, uniqueTokens)) add(token, { label, help, token }, place);
    for (const token of matchesOf(text, emailTokens)) {
      add(`${token}:${label}`, { label, help, token }, place);
    }
    if (place.pair !== null) {
      const token = text.trim();
      if (wholeSetting.test(token)) add(`${token}:${label}`, { label, help, token }, place);
      return;
    }
    for (const token of matchesOf(text, phraseTokens)) {
      add(token, { label: readableName(token.slice("YOUR ".length)), help: null, token }, place);
    }
  }

  for (const node of nodes) {
    for (const spec of nodeOf(node.type)?.fields ?? []) {
      const value = node.config[spec.name];
      const place = { nodeId: node.id, nodeKey: node.key, field: spec.name };
      if ((spec.kind === "text" || spec.kind === "textarea") && typeof value === "string") {
        inspect(value, spec.label, spec.help ?? null, { ...place, pair: null });
      }
      if (spec.kind === "pairs") {
        for (const [index, pair] of pairsIn(value).entries()) {
          inspect(pair.value, readableName(pair.key) || spec.label, null, {
            ...place,
            pair: index,
          });
        }
      }
    }
  }
  return [...found.values()];
}

export function fillExampleValue(
  node: Pick<SetupGraphNode, "id" | "config">,
  example: ExampleValue,
  value: string,
) {
  const { token } = example;
  if (token === null) return node.config;
  const fill = (text: string) => text.split(token).join(value);
  let config = node.config;
  for (const place of example.places) {
    if (place.nodeId !== node.id) continue;
    const current = config[place.field];
    if (typeof current === "string") {
      config = { ...config, [place.field]: fill(current) };
    } else if (Array.isArray(current)) {
      const next = current.map((item, index) =>
        index === place.pair &&
        item &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        typeof item.value === "string"
          ? { ...item, value: fill(item.value) }
          : item,
      );
      config = { ...config, [place.field]: next };
    }
  }
  return config;
}

function missingConnectionsOf(nodes: SetupGraphNode[], installed: InstalledPlugin[]) {
  const installedIds = new Set(installed.map((item) => item.id));
  const missing = new Map<string, MissingConnection>();
  for (const node of nodes) {
    const definition = nodeOf(node.type);
    const field = definition?.install ? installedPluginField : definition?.credentialField;
    if (!field) continue;
    const current = node.config[field];
    if (typeof current === "string" && installedIds.has(current)) continue;
    const wanted = slotKindOf(current);
    const install = definition?.install ?? (wanted ? installOf(wanted.plugin, wanted.type) : null);
    if (!install) continue;
    const id = `${install.plugin.id}:${install.name}`;
    const existing = missing.get(id);
    if (existing) {
      existing.nodes.push(node);
      continue;
    }
    missing.set(id, {
      id,
      install,
      nodes: [node],
      options: installed.filter(
        (item) => item.plugin === install.plugin.id && item.type === install.name,
      ),
    });
  }
  return [...missing.values()];
}

export function setupTasksOf(input: {
  graph: WorkflowGraph;
  installed: InstalledPlugin[];
  secretNames: string[];
  keptExamples?: string[];
}) {
  const { graph, installed, secretNames, keptExamples = [] } = input;
  const connections = missingConnectionsOf(graph.nodes, installed);
  const secrets = requirementsOfTemplateGraph(graph).secrets.filter(
    (name) => !secretNames.includes(name),
  );
  const examples = exampleValuesOf(graph.nodes).filter(({ id }) => !keptExamples.includes(id));
  return {
    connections,
    secrets,
    examples,
    count: connections.length + secrets.length + examples.length,
  };
}

export type SetupTasks = ReturnType<typeof setupTasksOf>;

export function installOfSecret(name: string) {
  const target = secretInstalls[name];
  return target ? installOf(...target) : null;
}

import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { httpCredentialsPluginId } from "@repo/engine/plugins";
import { installOf, installedPluginField, nodeOf } from "@repo/engine/registry";

export type TemplateInstall = { id: string; plugin: string; type: string };

export type TemplateRequirements = {
  plugins: { slot: string; plugin: string; type: string; label: string }[];
  secrets: string[];
  nodeTypes: string[];
  hosts: string[];
  codeNodeCount: number;
  needsWorkflowChoice: number;
};

export type TemplateRequirementNotes = {
  plugins: Record<string, string>;
  secrets: Record<string, string>;
};

export const slotPrefix = "$slot:";

const secretNamePattern = "[A-Z_][A-Z0-9_]*";
const secretDotPattern = new RegExp(`\\bsecrets\\.(${secretNamePattern})\\b`, "g");
const secretBracketPattern = new RegExp(
  `\\bsecrets\\[\\s*(['"])(${secretNamePattern})\\1\\s*\\]`,
  "g",
);
const urlPattern = /https?:\/\/[^\s"'<>\\]+/gi;

export function slotValueOf(slot: string) {
  return `${slotPrefix}${slot}`;
}

export function slotKeyOf(value: unknown) {
  if (typeof value !== "string" || !value.startsWith(slotPrefix)) return null;
  const key = value.slice(slotPrefix.length);
  return key.length > 0 ? key : null;
}

function kindOf(plugin: string, type: string) {
  return `${plugin}:${type}`;
}

function slotNameOf(plugin: string, type: string, index: number) {
  return `${plugin}:${type}:${index}`;
}

function parseSlotName(slot: string) {
  const match = /^(.+):([^:]+):(\d+)$/.exec(slot);
  if (!match) return null;
  return { plugin: match[1]!, type: match[2]!, index: Number(match[3]) };
}

export function isValidSlotPlaceholder(value: unknown) {
  const key = slotKeyOf(value);
  return key !== null && parseSlotName(key) !== null;
}

export function slotKindOf(value: unknown) {
  const key = slotKeyOf(value);
  return key ? parseSlotName(key) : null;
}

export function slotOfKind(plugin: string, type: string) {
  return slotValueOf(slotNameOf(plugin, type, 1));
}

// A credential whose kind is not known still has to stop the node, because an empty field means no authentication.
export const unknownCredentialSlot = slotOfKind(httpCredentialsPluginId, "bearer");

function credentialLabelOf(plugin: string, type: string) {
  return installOf(plugin, type)?.label ?? "Credential";
}

function collectStrings(value: JsonValue, into: string[]) {
  if (typeof value === "string") {
    into.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, into);
    return;
  }
  if (value && typeof value === "object") {
    for (const inner of Object.values(value)) collectStrings(inner, into);
  }
}

function secretsIn(text: string, into: Set<string>) {
  for (const match of text.matchAll(secretDotPattern)) into.add(match[1]!);
  for (const match of text.matchAll(secretBracketPattern)) into.add(match[2]!);
}

function hostsIn(text: string, into: Set<string>) {
  for (const match of text.matchAll(urlPattern)) {
    const raw = match[0]!.replace(/[),.;]+$/, "");
    try {
      const host = new URL(raw).hostname;
      if (host) into.add(host);
    } catch {
      continue;
    }
  }
}

const callerDetails = ["authUsername", "ipAllowlist", "allowedOrigins"];

// Who may call a webhook says where its owner's servers are, so a shared copy starts without it.
// The credentials themselves are only ever names of secrets, which the template lists as needed.
function withoutCallerDetails(config: Record<string, JsonValue>) {
  const filled = callerDetails.filter((name) => {
    const value = config[name];
    return typeof value === "string" && value.trim() !== "" && !value.includes("secrets.");
  });
  if (filled.length === 0) return config;
  return { ...config, ...Object.fromEntries(filled.map((name) => [name, ""])) };
}

export function toTemplateGraph(graph: WorkflowGraph, installs: TemplateInstall[]) {
  const byId = new Map(installs.map((item) => [item.id, item]));
  const slotByInstall = new Map<string, string>();
  const nextIndex = new Map<string, number>();
  const plugins: TemplateRequirements["plugins"] = [];
  const secrets = new Set<string>();
  const nodeTypes: string[] = [];
  const seenTypes = new Set<string>();
  const hosts = new Set<string>();
  let codeNodeCount = 0;
  let needsWorkflowChoice = 0;

  function slotFor(plugin: string, type: string, label: string, installId: string | null) {
    const kind = kindOf(plugin, type);
    if (!installId) {
      const slot = slotNameOf(plugin, type, 1);
      if (!plugins.some((item) => item.slot === slot)) {
        plugins.push({ slot, plugin, type, label });
        nextIndex.set(kind, Math.max(nextIndex.get(kind) ?? 1, 1));
      }
      return slot;
    }
    const existing = slotByInstall.get(installId);
    if (existing) return existing;
    const index = (nextIndex.get(kind) ?? 0) + 1;
    nextIndex.set(kind, index);
    const slot = slotNameOf(plugin, type, index);
    slotByInstall.set(installId, slot);
    plugins.push({ slot, plugin, type, label });
    return slot;
  }

  const nodes = graph.nodes.map((node) => {
    if (!seenTypes.has(node.type)) {
      seenTypes.add(node.type);
      nodeTypes.push(node.type);
    }
    if (node.type === "code") codeNodeCount += 1;

    const strings: string[] = [];
    collectStrings(node.config, strings);
    for (const text of strings) {
      secretsIn(text, secrets);
      hostsIn(text, hosts);
    }

    const definition = nodeOf(node.type);
    let config = node.config;
    if (definition?.install) {
      const raw = node.config[installedPluginField];
      const installId = typeof raw === "string" && raw ? raw : null;
      const found = installId ? byId.get(installId) : undefined;
      const plugin = found?.plugin ?? definition.install.plugin.id;
      const type = found?.type ?? definition.install.name;
      const slot = slotFor(plugin, type, definition.install.label, installId);
      config = { ...config, [installedPluginField]: slotValueOf(slot) };
    }
    const credentialField = definition?.credentialField;
    const credentialId = credentialField ? node.config[credentialField] : null;
    if (credentialField && typeof credentialId === "string" && credentialId) {
      const found =
        byId.get(credentialId) ?? slotKindOf(credentialId) ?? slotKindOf(unknownCredentialSlot)!;
      const slot = slotFor(
        found.plugin,
        found.type,
        credentialLabelOf(found.plugin, found.type),
        "id" in found ? found.id : credentialId,
      );
      config = { ...config, [credentialField]: slotValueOf(slot) };
    }
    if (node.type === "run_workflow") {
      needsWorkflowChoice += 1;
      config = { ...config, workflowId: "" };
    }
    if (node.type === "webhook_trigger") config = withoutCallerDetails(config);
    return config === node.config ? node : { ...node, config };
  });

  return {
    graph: { ...graph, nodes },
    requirements: {
      plugins,
      secrets: [...secrets].sort(),
      nodeTypes,
      hosts: [...hosts],
      codeNodeCount,
      needsWorkflowChoice,
    } satisfies TemplateRequirements,
  };
}

export function sanitiseImportedGraph(graph: WorkflowGraph): WorkflowGraph {
  const nodes = graph.nodes.map((node) => {
    let config = node.config;
    const definition = nodeOf(node.type);
    if (definition?.install) {
      const raw = config[installedPluginField];
      if (!isValidSlotPlaceholder(raw)) {
        config = { ...config, [installedPluginField]: "" };
      }
    }
    const credentialField = definition?.credentialField;
    const credential = credentialField ? config[credentialField] : "";
    const names = typeof credential === "string" && credential !== "";
    if (credentialField && names && !isValidSlotPlaceholder(credential)) {
      config = { ...config, [credentialField]: unknownCredentialSlot };
    }
    if (node.type === "run_workflow" && config.workflowId !== "") {
      config = { ...config, workflowId: "" };
    }
    return config === node.config ? node : { ...node, config };
  });
  return { ...graph, nodes };
}

export function requirementsOfTemplateGraph(graph: WorkflowGraph): TemplateRequirements {
  const plugins: TemplateRequirements["plugins"] = [];
  const secrets = new Set<string>();
  const nodeTypes: string[] = [];
  const seenTypes = new Set<string>();
  const hosts = new Set<string>();
  let codeNodeCount = 0;
  let needsWorkflowChoice = 0;

  for (const node of graph.nodes) {
    if (!seenTypes.has(node.type)) {
      seenTypes.add(node.type);
      nodeTypes.push(node.type);
    }
    if (node.type === "code") codeNodeCount += 1;
    if (node.type === "run_workflow") needsWorkflowChoice += 1;

    const strings: string[] = [];
    collectStrings(node.config, strings);
    for (const text of strings) {
      secretsIn(text, secrets);
      hostsIn(text, hosts);
    }

    const definition = nodeOf(node.type);
    const field = definition?.install ? installedPluginField : definition?.credentialField;
    if (!field) continue;
    const slot = slotKeyOf(node.config[field]);
    const parsed = slot ? parseSlotName(slot) : null;
    if (!parsed) continue;
    if (plugins.some((item) => item.slot === slot)) continue;
    plugins.push({
      slot: slot!,
      plugin: parsed.plugin,
      type: parsed.type,
      label: definition?.install?.label ?? credentialLabelOf(parsed.plugin, parsed.type),
    });
  }

  return {
    plugins,
    secrets: [...secrets].sort(),
    nodeTypes,
    hosts: [...hosts],
    codeNodeCount,
    needsWorkflowChoice,
  };
}

export function prepareImportedTemplate(graph: WorkflowGraph) {
  const sanitised = sanitiseImportedGraph(graph);
  return {
    graph: sanitised,
    requirements: requirementsOfTemplateGraph(sanitised),
  };
}

export function fromTemplateGraph(graph: WorkflowGraph, targetInstalls: TemplateInstall[]) {
  const ofKind = new Map<string, TemplateInstall[]>();
  for (const item of targetInstalls) {
    const kind = kindOf(item.plugin, item.type);
    const list = ofKind.get(kind) ?? [];
    list.push(item);
    ofKind.set(kind, list);
  }

  function resolve(value: string) {
    const slot = slotKeyOf(value);
    if (!slot) return value.startsWith(slotPrefix) ? "" : value;
    const parsed = parseSlotName(slot);
    if (!parsed) return "";
    const matches = ofKind.get(kindOf(parsed.plugin, parsed.type)) ?? [];
    if (matches.length === 1 && parsed.index === 1) return matches[0]!.id;
    return "";
  }

  const nodes = graph.nodes.map((node) => {
    const definition = nodeOf(node.type);
    const credentialField = definition?.credentialField;
    if (credentialField) {
      const raw = node.config[credentialField];
      if (typeof raw !== "string" || !raw.startsWith(slotPrefix)) return node;
      // An unmatched credential keeps its placeholder, so the node fails instead of sending the request unsigned.
      const resolved = resolve(raw) || (isValidSlotPlaceholder(raw) ? raw : "");
      return { ...node, config: { ...node.config, [credentialField]: resolved } };
    }
    if (!definition?.install) return node;
    const raw = node.config[installedPluginField];
    if (typeof raw !== "string" || !raw.startsWith(slotPrefix)) return node;
    return {
      ...node,
      config: { ...node.config, [installedPluginField]: resolve(raw) },
    };
  });

  return { ...graph, nodes };
}

export function notesForRequirements(
  notes: TemplateRequirementNotes | undefined,
  requirements: TemplateRequirements,
): TemplateRequirementNotes {
  const plugins: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  const pluginSlots = new Set(requirements.plugins.map((item) => item.slot));
  const secretNames = new Set(requirements.secrets);
  for (const [key, value] of Object.entries(notes?.plugins ?? {})) {
    if (pluginSlots.has(key) && value.trim()) plugins[key] = value.trim();
  }
  for (const [key, value] of Object.entries(notes?.secrets ?? {})) {
    if (secretNames.has(key) && value.trim()) secrets[key] = value.trim();
  }
  return { plugins, secrets };
}

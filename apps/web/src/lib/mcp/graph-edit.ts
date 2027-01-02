import {
  annotationColors,
  defaultHandle,
  errorModes,
  graphNodeSchema,
  jsonSchema,
  maxNodeTries,
  maxRetryWaitMs,
  nodeKeyPattern,
  noteTextMax,
  renameKeyReferences,
  retryBackoffs,
  retryOnModes,
  sectionTitleMax,
} from "@repo/engine/graph";
import type {
  GraphAnnotation,
  GraphNode,
  GraphNote,
  GraphSection,
  JsonValue,
  NodeRetry,
  RetryOn,
  WorkflowGraph,
} from "@repo/engine/graph";
import {
  defaultConfigOf,
  defaultRetryOnOf,
  inputHandlesOf,
  installOf,
  installedPluginField,
  isTriggerType,
  nodeDefinitions,
  nodeOf,
  nodeHandlesOf,
} from "@repo/engine/registry";
import { configInZone } from "@repo/engine/schedule";
import { hasCycle } from "@repo/engine/validate";
import { z } from "zod";

import { randomToken } from "~/lib/id";
import { slotKindOf, slotOfKind } from "~/lib/templates/sanitize";
import {
  annotationRect,
  boundsOf,
  estimatedNodeRect,
  noteSizeFor,
  overlaps,
  sectionRectAround,
  sectionSize,
  sectionsOf,
} from "~/lib/workflows/annotations";
import { edgeIdOf, uniqueKey } from "~/lib/workflows/graph-ids";
import { tidyLayout } from "~/lib/workflows/tidy-layout";

const noteGap = 24;
const columnGap = 280;
const rowGap = 140;

const nodeRef = z
  .string()
  .min(1)
  .describe(
    "A node id, or a node key such as http_1. Keys of nodes added earlier in the same call work too.",
  );

const configInput = z
  .record(z.string(), jsonSchema)
  .describe("Node settings. list_node_types with types gives the fields each node type takes.");

const inputRef = z
  .string()
  .min(1)
  .describe(
    "For a node with named inputs, such as Merge: the input to use, by its id or name in config.inputs.",
  );

const positionInput = z.object({ x: z.number(), y: z.number() });
const retryInput = z
  .object({
    maxTries: z
      .number()
      .int()
      .min(2)
      .max(maxNodeTries)
      .default(3)
      .describe(`Tries in all, counting the first: 2-${maxNodeTries}.`),
    waitMs: z
      .number()
      .int()
      .min(0)
      .max(maxRetryWaitMs)
      .default(1000)
      .describe("The wait before the second try, in milliseconds, up to 24 hours."),
    backoff: z
      .enum(retryBackoffs)
      .default("exponential")
      .describe(
        "fixed waits waitMs each time, linear waits waitMs times the number of failed tries, exponential doubles the wait each time.",
      ),
    maxWaitMs: z
      .number()
      .int()
      .min(0)
      .max(maxRetryWaitMs)
      .optional()
      .describe("The longest a single wait may grow to. Leave out for 24 hours."),
    jitter: z
      .boolean()
      .default(true)
      .describe("Wait a random time between half and all of each wait."),
    on: z
      .enum(retryOnModes)
      .optional()
      .describe(
        "transient retries network errors, timeouts, 408, 425, 429 and 5xx, and fails at once on other 4xx and errors a retry cannot fix. rejected retries only failures where the service turned the request away (429, 503, 408, 425, refused connections), for actions that must not happen twice such as sending email or charging a card. any retries every error. Left out, a node keeps the mode it has; a node without one gets rejected when it sends, creates or changes something (plugin actions and HTTP requests other than GET) and transient otherwise.",
      ),
  })
  .describe(
    "Try the node again when it fails. A Retry-After or rate limit header longer than the wait is waited for instead. Waits over a minute pause the run, like a long Wait node.",
  );
const timeoutInput = graphNodeSchema.shape.timeoutMs
  .unwrap()
  .describe("Fail the node when it runs longer than this many milliseconds (1000-3600000).");

const approvalInput = z
  .boolean()
  .describe(
    "For a node connected to an AI Agent's tools output: pause the run until a person approves or rejects each call the agent makes to it.",
  );

const sizeInput = z.object({
  width: z.number().min(40).max(20_000),
  height: z.number().min(40).max(20_000),
});

const colorInput = z.enum(annotationColors);

const noteRef = z.string().min(1).describe("A note id, from get_workflow.");

const sectionRef = z
  .string()
  .min(1)
  .describe("A section id, or its title when only one section has that title.");

const sectionNodesInput = z
  .array(nodeRef)
  .min(1)
  .max(200)
  .describe("Nodes the section should surround. The section is sized and placed to fit them.");

const [firstType, ...otherTypes] = nodeDefinitions.map((definition) => definition.type);
const nodeTypeInput = z
  .enum([firstType ?? "manual_trigger", ...otherTypes])
  .describe("A node type from search_node_types or list_node_types, such as http_request.");

export const graphOperation = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("add_node"),
    type: nodeTypeInput,
    key: z
      .string()
      .regex(nodeKeyPattern)
      .max(64)
      .optional()
      .describe(
        "Name used to read this node in expressions, as nodes.<key>. Generated when left out.",
      ),
    config: configInput.optional(),
    onError: z.enum(errorModes).optional(),
    retry: retryInput.optional(),
    timeoutMs: timeoutInput.optional(),
    needsApproval: approvalInput.optional(),
    position: positionInput.optional(),
    after: z
      .object({
        node: nodeRef,
        handle: z
          .string()
          .optional()
          .describe(
            "Output to connect from: out for most nodes, true/false for If, each/done for Loop. For Switch: a case id (mode value), a rule id (mode rules) or a number from 0 (mode expression), or default.",
          ),
      })
      .optional()
      .describe("Connect an existing node to this new one, and place the new node to its right."),
  }),
  z.object({
    op: z.literal("update_node"),
    node: nodeRef,
    key: z
      .string()
      .regex(nodeKeyPattern)
      .max(64)
      .optional()
      .describe("Rename the node. Expressions that read nodes.<old key> are rewritten."),
    config: configInput.optional(),
    replaceConfig: z
      .boolean()
      .optional()
      .describe("Replace the whole config instead of merging the given fields into it."),
    onError: z.enum(errorModes).optional(),
    retry: retryInput.nullable().optional().describe("null turns retries off."),
    timeoutMs: timeoutInput.nullable().optional().describe("null removes the time limit."),
    needsApproval: approvalInput.optional(),
    position: positionInput.optional(),
  }),
  z.object({ op: z.literal("remove_node"), node: nodeRef }),
  z.object({
    op: z.literal("connect"),
    from: nodeRef,
    handle: z.string().optional().describe("Output of the source node. Defaults to out."),
    to: nodeRef,
    toInput: inputRef
      .optional()
      .describe(
        "For a node with named inputs, such as Merge: the input to connect to, by its id or name in config.inputs. Defaults to the first input with no connection. Each input takes one connection.",
      ),
  }),
  z.object({
    op: z.literal("disconnect"),
    from: nodeRef,
    handle: z.string().optional(),
    to: nodeRef,
    toInput: inputRef.optional(),
  }),
  z.object({
    op: z.literal("add_note"),
    text: z
      .string()
      .max(noteTextMax)
      .describe("What the note says, as Markdown. Notes never run; they explain the workflow."),
    color: colorInput.optional(),
    near: nodeRef.optional().describe("Place the note just above this node."),
    position: positionInput.optional(),
    size: sizeInput.optional(),
  }),
  z.object({
    op: z.literal("update_note"),
    note: noteRef,
    text: z.string().max(noteTextMax).optional(),
    color: colorInput.optional(),
    position: positionInput.optional(),
    size: sizeInput.optional(),
  }),
  z.object({ op: z.literal("remove_note"), note: noteRef }),
  z.object({
    op: z.literal("add_section"),
    title: z
      .string()
      .max(sectionTitleMax)
      .describe("Short name for this part of the workflow, such as Authentication."),
    color: colorInput.optional(),
    nodes: sectionNodesInput.optional(),
    position: positionInput.optional(),
    size: sizeInput.optional(),
  }),
  z.object({
    op: z.literal("update_section"),
    section: sectionRef,
    title: z.string().max(sectionTitleMax).optional(),
    color: colorInput.optional(),
    nodes: sectionNodesInput
      .optional()
      .describe("Resize and move the section so it surrounds exactly these nodes."),
    position: positionInput.optional(),
    size: sizeInput.optional(),
  }),
  z.object({
    op: z.literal("tidy"),
  }),
  z.object({
    op: z.literal("remove_section"),
    section: sectionRef.describe(
      "A section id, or its title when only one section has that title. Its nodes are kept.",
    ),
  }),
]);

export type GraphOperation = z.infer<typeof graphOperation>;

function findNode(graph: WorkflowGraph, ref: string) {
  const node =
    graph.nodes.find((item) => item.id === ref) ?? graph.nodes.find((item) => item.key === ref);
  if (!node) throw new Error(`There is no node with the id or key ${ref}.`);
  return node;
}

function definitionOf(node: GraphNode) {
  const definition = nodeOf(node.type);
  if (!definition) throw new Error(`${node.key}: ${node.type} is not an available node type.`);
  return definition;
}

function checkConfig(node: GraphNode) {
  const parsed = definitionOf(node).config.safeParse(node.config);
  if (parsed.success) return;
  const issue = parsed.error.issues[0];
  const field = issue?.path.join(".") || "config";
  throw new Error(`${node.key}: ${field} is not valid. ${issue?.message ?? ""}`.trim());
}

function checkHandle(node: GraphNode, handle: string) {
  const handles = nodeHandlesOf(node).map((item) => item.id);
  if (!handles.includes(handle)) {
    throw new Error(
      `${node.key} has no output named ${handle}. Use one of: ${handles.join(", ")}.`,
    );
  }
}

function findInput(node: GraphNode, ref: string) {
  const inputs = inputHandlesOf(node.type, node.config);
  if (inputs.length === 0) {
    throw new Error(`${node.key} has no named inputs. Leave toInput out.`);
  }
  const input = inputs.find((item) => item.id === ref) ?? inputs.find((item) => item.label === ref);
  if (!input) {
    throw new Error(
      `${node.key} has no input named ${ref}. Use one of: ${inputs.map((item) => item.label).join(", ")}.`,
    );
  }
  return input;
}

function inputFor(
  graph: WorkflowGraph,
  source: GraphNode,
  handle: string,
  target: GraphNode,
  ref?: string,
) {
  const inputs = inputHandlesOf(target.type, target.config);
  if (inputs.length === 0 && ref === undefined) return null;
  const incoming = graph.edges.filter((edge) => edge.target === target.id);
  const holderOf = (id: string) => incoming.find((edge) => edge.targetHandle === id);
  if (ref === undefined) {
    const wired = incoming.find(
      (edge) => edge.source === source.id && edge.sourceHandle === handle,
    );
    const held = inputs.find((item) => item.id === wired?.targetHandle);
    if (held) return held;
    const free = inputs.find((item) => !holderOf(item.id));
    if (free) return free;
    throw new Error(
      `Every input of ${target.key} already has a connection. Add an input to its config.inputs first.`,
    );
  }
  const input = findInput(target, ref);
  const holder = holderOf(input.id);
  if (holder && (holder.source !== source.id || holder.sourceHandle !== handle)) {
    const other = graph.nodes.find((node) => node.id === holder.source);
    throw new Error(
      `The input ${input.label} of ${target.key} already has a connection from ${other?.key ?? holder.source}. An input takes one connection, so disconnect that one or add an input.`,
    );
  }
  return input;
}

function connect(
  graph: WorkflowGraph,
  source: GraphNode,
  handle: string,
  target: GraphNode,
  toInput?: string,
) {
  if (source.id === target.id) throw new Error("A node cannot connect to itself.");
  if (isTriggerType(target.type)) {
    throw new Error(`${target.key} is a trigger and cannot have an incoming connection.`);
  }
  checkHandle(source, handle);
  const input = inputFor(graph, source, handle, target, toInput);
  const id = edgeIdOf(source.id, handle, target.id, input?.id);
  if (graph.edges.some((edge) => edge.id === id)) return input;
  graph.edges.push({
    id,
    source: source.id,
    sourceHandle: handle,
    target: target.id,
    ...(input ? { targetHandle: input.id } : {}),
  });
  if (hasCycle(graph)) {
    graph.edges.pop();
    throw new Error(
      `Connecting ${source.key} to ${target.key} would make a cycle. Use a Loop node to repeat steps.`,
    );
  }
  return input;
}

function staleInputEdges(graph: WorkflowGraph, node: GraphNode) {
  const inputs = inputHandlesOf(node.type, node.config);
  if (inputs.length === 0) return [];
  return graph.edges.filter(
    (edge) => edge.target === node.id && !inputs.some((input) => input.id === edge.targetHandle),
  );
}

function freePosition(graph: WorkflowGraph, after: GraphNode | null) {
  if (after) {
    const x = after.position.x + columnGap;
    const taken = graph.nodes.filter((node) => Math.abs(node.position.x - x) < columnGap / 2);
    let y = after.position.y;
    const isTaken = () => taken.some((node) => Math.abs(node.position.y - y) < rowGap / 2);
    for (let row = 0; row < taken.length && isTaken(); row++) y += rowGap;
    return { x, y };
  }
  if (graph.nodes.length === 0) return { x: 0, y: 0 };
  const right = Math.max(...graph.nodes.map((node) => node.position.x));
  return { x: right + columnGap, y: 0 };
}

function annotationsOf(graph: WorkflowGraph) {
  graph.annotations ??= [];
  return graph.annotations;
}

function findNote(graph: WorkflowGraph, ref: string) {
  const note = annotationsOf(graph).find(
    (item): item is GraphNote => item.kind === "note" && item.id === ref,
  );
  if (!note) throw new Error(`There is no note with the id ${ref}.`);
  return note;
}

function findSection(graph: WorkflowGraph, ref: string) {
  const sections = annotationsOf(graph).filter(
    (item): item is GraphSection => item.kind === "section",
  );
  const byId = sections.find((item) => item.id === ref);
  if (byId) return byId;
  const byTitle = sections.filter((item) => item.title === ref);
  if (byTitle.length === 1) return byTitle[0]!;
  if (byTitle.length > 1) {
    throw new Error(`More than one section is titled ${ref}. Use the section id instead.`);
  }
  throw new Error(`There is no section with the id or title ${ref}.`);
}

function contentBounds(graph: WorkflowGraph) {
  return boundsOf([
    ...graph.nodes.map(estimatedNodeRect),
    ...annotationsOf(graph).map(annotationRect),
  ]);
}

function rectAroundNodes(graph: WorkflowGraph, refs: string[]) {
  const rect = sectionRectAround(refs.map((ref) => estimatedNodeRect(findNode(graph, ref))));
  if (!rect) throw new Error("A section needs at least one node to surround.");
  return rect;
}

function positionNear(
  graph: WorkflowGraph,
  node: GraphNode,
  size: { width: number; height: number },
) {
  const anchor = estimatedNodeRect(node);
  const others = graph.nodes.filter((item) => item.id !== node.id).map(estimatedNodeRect);
  const above = { x: anchor.x, y: anchor.y - size.height - noteGap };
  const below = { x: anchor.x, y: anchor.y + anchor.height + noteGap };
  const isFree = (position: { x: number; y: number }) =>
    !others.some((rect) => overlaps({ ...position, ...size }, rect));
  return [above, below].find(isFree) ?? above;
}

function placeAnnotation(
  annotation: GraphAnnotation,
  position: { x: number; y: number } | undefined,
  size: { width: number; height: number } | undefined,
) {
  if (position) annotation.position = position;
  if (size) annotation.size = size;
}

function mergeConfig(
  current: Record<string, JsonValue>,
  patch: Record<string, JsonValue> | undefined,
  replace: boolean,
) {
  if (!patch) return current;
  return replace ? patch : { ...current, ...patch };
}

export type EditResult = {
  graph: WorkflowGraph;
  changes: string[];
};

function withRetryMode(
  retry: Omit<NodeRetry, "on"> & { on?: RetryOn },
  type: string,
  config: Record<string, JsonValue>,
  current?: RetryOn,
): NodeRetry {
  return { ...retry, on: retry.on ?? current ?? defaultRetryOnOf(type, config) };
}

export type InstalledChoice = { id: string; name: string; plugin: string; type: string };

function idsOf(options: InstalledChoice[]) {
  return options.map((item) => `${item.id} (${item.name})`).join(", ");
}

function pluginChoiceProblem(node: GraphNode, installed: readonly InstalledChoice[]) {
  const needed = nodeOf(node.type)?.install;
  const value = node.config[installedPluginField];
  if (!needed || typeof value !== "string" || value === "") return null;
  const isKind = (item: { plugin: string; type: string }) =>
    item.plugin === needed.plugin.id && item.type === needed.name;
  const found = installed.find((item) => item.id === value);
  if (found && isKind(found)) return null;
  const slot = slotKindOf(value);
  if (slot && isKind(slot)) return null;
  const options = installed.filter(isKind);
  if (found) {
    return `${node.key}: ${found.name} is not a ${needed.label} plugin. ${
      options.length > 0 ? `Use one of: ${idsOf(options)}.` : "Leave plugin empty."
    }`;
  }
  return options.length > 0
    ? `${node.key}: plugin must be the id of an installed ${needed.label} plugin. Use one of: ${idsOf(options)}.`
    : `${node.key}: this project has no ${needed.label} plugin yet, so plugin must be left empty. Do not invent an id. Add the node without it and the user connects the plugin afterwards.`;
}

function credentialChoiceProblem(node: GraphNode, installed: readonly InstalledChoice[]) {
  const field = nodeOf(node.type)?.credentialField;
  const value = field ? node.config[field] : undefined;
  if (!field || typeof value !== "string" || value === "") return null;
  const found = installed.find((item) => item.id === value);
  const kind = found ?? slotKindOf(value);
  if (kind && installOf(kind.plugin, kind.type)?.httpAuth) return null;
  if (found) return `${node.key}: ${found.name} cannot sign an HTTP request. Pick another one.`;
  return `${node.key}: ${field} must be empty, the id of an installed plugin from acceptsCredential, or a placeholder such as ${slotOfKind("http-credentials", "bearer")} for a credential the user will connect afterwards.`;
}

function installChoiceOf(node: GraphNode) {
  const definition = nodeOf(node.type);
  const field = definition?.install ? installedPluginField : definition?.credentialField;
  return field ? node.config[field] : undefined;
}

function installChoiceProblem(node: GraphNode, installed: readonly InstalledChoice[]) {
  return pluginChoiceProblem(node, installed) ?? credentialChoiceProblem(node, installed);
}

export function installChoiceIssues(graph: WorkflowGraph, installed: readonly InstalledChoice[]) {
  return graph.nodes.flatMap((node) => {
    const message = installChoiceProblem(node, installed);
    return message ? [{ nodeId: node.id, message }] : [];
  });
}

export function placeholderIssues(graph: WorkflowGraph) {
  return graph.nodes.flatMap((node) => {
    const kind = slotKindOf(installChoiceOf(node));
    const label = kind ? (installOf(kind.plugin, kind.type)?.label ?? "plugin") : null;
    return label
      ? [{ nodeId: node.id, message: `${node.key}: Connect a ${label} plugin before this runs.` }]
      : [];
  });
}

function checkInstallChoice(node: GraphNode, installed: readonly InstalledChoice[] | undefined) {
  const problem = installed ? installChoiceProblem(node, installed) : null;
  if (problem) throw new Error(problem);
}

function onlyInstallFor(type: string, installed: readonly InstalledChoice[] | undefined) {
  const needed = nodeOf(type)?.install;
  if (!needed || !installed) return null;
  const options = installed.filter(
    (item) => item.plugin === needed.plugin.id && item.type === needed.name,
  );
  return options.length === 1 ? options[0]! : null;
}

export function applyOperations(
  source: WorkflowGraph,
  operations: GraphOperation[],
  installed?: readonly InstalledChoice[],
  timezone = "UTC",
): EditResult {
  const graph: WorkflowGraph = structuredClone(source);
  const changes: string[] = [];

  operations.forEach((operation, index) => {
    try {
      if (operation.op === "add_node") {
        const keys = new Set(graph.nodes.map((node) => node.key));
        const key = operation.key ?? uniqueKey(nodeOf(operation.type)?.keyPrefix ?? "node", keys);
        if (keys.has(key)) throw new Error(`Another node already uses the key ${key}.`);
        const parent = operation.after ? findNode(graph, operation.after.node) : null;
        const only = onlyInstallFor(operation.type, installed);
        const picked = only !== null && !operation.config?.[installedPluginField];
        const config = {
          ...configInZone(operation.type, defaultConfigOf(operation.type), timezone),
          ...operation.config,
          ...(picked ? { [installedPluginField]: only.id } : {}),
        };
        const node: GraphNode = {
          id: randomToken(8),
          type: operation.type,
          key,
          position: operation.position ?? freePosition(graph, parent),
          config,
          onError: operation.onError ?? "stop",
          ...(operation.retry
            ? { retry: withRetryMode(operation.retry, operation.type, config) }
            : {}),
          ...(operation.timeoutMs === undefined ? {} : { timeoutMs: operation.timeoutMs }),
          ...(operation.needsApproval ? { needsApproval: true } : {}),
        };
        checkConfig(node);
        checkInstallChoice(node, installed);
        graph.nodes.push(node);
        if (parent) connect(graph, parent, operation.after?.handle ?? defaultHandle, node);
        changes.push(
          picked
            ? `Added ${node.key} (${operation.type}, id ${node.id}), using the installed plugin ${only.name}.`
            : `Added ${node.key} (${operation.type}, id ${node.id}).`,
        );
        return;
      }

      if (operation.op === "update_node") {
        const node = findNode(graph, operation.node);
        if (operation.key && operation.key !== node.key) {
          if (graph.nodes.some((item) => item.key === operation.key)) {
            throw new Error(`Another node already uses the key ${operation.key}.`);
          }
          const previousKey = node.key;
          for (const item of graph.nodes) {
            item.config = renameKeyReferences(item.config, previousKey, operation.key);
          }
          node.key = operation.key;
          changes.push(`Renamed ${previousKey} to ${node.key}.`);
        }
        const previousChoice = installChoiceOf(node);
        node.config = mergeConfig(node.config, operation.config, operation.replaceConfig ?? false);
        if (operation.onError) node.onError = operation.onError;
        if (operation.retry === null) delete node.retry;
        else if (operation.retry) {
          node.retry = withRetryMode(operation.retry, node.type, node.config, node.retry?.on);
        }
        if (operation.timeoutMs === null) delete node.timeoutMs;
        else if (operation.timeoutMs !== undefined) node.timeoutMs = operation.timeoutMs;
        if (operation.needsApproval === false) delete node.needsApproval;
        else if (operation.needsApproval) node.needsApproval = true;
        if (operation.position) node.position = operation.position;
        checkConfig(node);
        if (installChoiceOf(node) !== previousChoice) checkInstallChoice(node, installed);
        const handles = new Set(nodeHandlesOf(node).map((item) => item.id));
        const dropped = [
          ...graph.edges.filter(
            (edge) => edge.source === node.id && !handles.has(edge.sourceHandle),
          ),
          ...staleInputEdges(graph, node),
        ];
        const droppedEdges = new Set(dropped);
        graph.edges = graph.edges.filter((edge) => !droppedEdges.has(edge));
        changes.push(
          dropped.length > 0
            ? `Updated ${node.key} and removed ${dropped.length} connection(s) on outputs or inputs that no longer exist.`
            : `Updated ${node.key}.`,
        );
        return;
      }

      if (operation.op === "remove_node") {
        const node = findNode(graph, operation.node);
        graph.nodes = graph.nodes.filter((item) => item.id !== node.id);
        graph.edges = graph.edges.filter(
          (edge) => edge.source !== node.id && edge.target !== node.id,
        );
        changes.push(`Removed ${node.key}.`);
        return;
      }

      if (operation.op === "add_note") {
        const size = operation.size ?? noteSizeFor(operation.text);
        const origin = contentBounds(graph) ?? { x: 0, y: 0 };
        const note: GraphNote = {
          id: randomToken(8),
          kind: "note",
          position:
            operation.position ??
            (operation.near
              ? positionNear(graph, findNode(graph, operation.near), size)
              : { x: origin.x, y: origin.y - size.height - 48 }),
          size,
          color: operation.color ?? "amber",
          text: operation.text,
        };
        annotationsOf(graph).push(note);
        changes.push(`Added a note (id ${note.id}).`);
        return;
      }

      if (operation.op === "update_note") {
        const note = findNote(graph, operation.note);
        if (operation.text !== undefined) note.text = operation.text;
        if (operation.color) note.color = operation.color;
        placeAnnotation(note, operation.position, operation.size);
        changes.push(`Updated the note ${note.id}.`);
        return;
      }

      if (operation.op === "remove_note") {
        const note = findNote(graph, operation.note);
        graph.annotations = annotationsOf(graph).filter((item) => item.id !== note.id);
        changes.push(`Removed the note ${note.id}.`);
        return;
      }

      if (operation.op === "add_section") {
        const around = operation.nodes ? rectAroundNodes(graph, operation.nodes) : null;
        const bounds = contentBounds(graph);
        const size = operation.size ?? around ?? sectionSize;
        const section: GraphSection = {
          id: randomToken(8),
          kind: "section",
          position:
            operation.position ??
            (around
              ? { x: around.x, y: around.y }
              : { x: bounds?.x ?? 0, y: bounds ? bounds.y + bounds.height + 64 : 0 }),
          size: { width: size.width, height: size.height },
          color: operation.color ?? "gray",
          title: operation.title,
        };
        annotationsOf(graph).push(section);
        changes.push(`Added the section ${section.title || "Untitled"} (id ${section.id}).`);
        return;
      }

      if (operation.op === "update_section") {
        const section = findSection(graph, operation.section);
        if (operation.title !== undefined) section.title = operation.title;
        if (operation.color) section.color = operation.color;
        if (operation.nodes) {
          const around = rectAroundNodes(graph, operation.nodes);
          section.position = { x: around.x, y: around.y };
          section.size = { width: around.width, height: around.height };
        }
        placeAnnotation(section, operation.position, operation.size);
        changes.push(`Updated the section ${section.title || section.id}.`);
        return;
      }

      if (operation.op === "remove_section") {
        const section = findSection(graph, operation.section);
        graph.annotations = annotationsOf(graph).filter((item) => item.id !== section.id);
        changes.push(`Removed the section ${section.title || section.id}. Its nodes were kept.`);
        return;
      }

      if (operation.op === "tidy") {
        const layout = tidyLayout({
          nodes: graph.nodes.map((node) => ({ id: node.id, ...estimatedNodeRect(node) })),
          links: graph.edges,
          sections: sectionsOf(graph).map((item) => ({ id: item.id, ...annotationRect(item) })),
          notes: annotationsOf(graph)
            .filter((item) => item.kind === "note" || item.kind === "video")
            .map((item) => ({ id: item.id, ...annotationRect(item) })),
        });
        for (const node of graph.nodes) node.position = layout.nodes.get(node.id) ?? node.position;
        for (const item of annotationsOf(graph)) {
          const frame = layout.sections.get(item.id);
          if (frame) item.size = { width: frame.width, height: frame.height };
          item.position = frame
            ? { x: frame.x, y: frame.y }
            : (layout.notes.get(item.id) ?? item.position);
        }
        changes.push("Tidied the layout.");
        return;
      }

      const from = findNode(graph, operation.from);
      const to = findNode(graph, operation.to);
      const handle = operation.handle ?? defaultHandle;

      if (operation.op === "connect") {
        const input = connect(graph, from, handle, to, operation.toInput);
        changes.push(
          input
            ? `Connected ${from.key}.${handle} to the input ${input.label} of ${to.key}.`
            : `Connected ${from.key}.${handle} to ${to.key}.`,
        );
        return;
      }

      const input = operation.toInput === undefined ? null : findInput(to, operation.toInput);
      const removed = new Set(
        graph.edges.filter(
          (edge) =>
            edge.source === from.id &&
            edge.sourceHandle === handle &&
            edge.target === to.id &&
            (!input || edge.targetHandle === input.id),
        ),
      );
      if (removed.size === 0) {
        throw new Error(
          input
            ? `${from.key}.${handle} is not connected to the input ${input.label} of ${to.key}.`
            : `${from.key}.${handle} is not connected to ${to.key}.`,
        );
      }
      graph.edges = graph.edges.filter((edge) => !removed.has(edge));
      changes.push(`Disconnected ${from.key}.${handle} from ${to.key}.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(
        `Operation ${index + 1} (${operation.op}) failed: ${message} No changes were saved.`,
      );
    }
  });

  return { graph, changes };
}

export function configIssues(graph: WorkflowGraph) {
  return graph.nodes.flatMap((node) => {
    try {
      checkConfig(node);
      return [];
    } catch (error) {
      return [{ nodeId: node.id, message: error instanceof Error ? error.message : String(error) }];
    }
  });
}

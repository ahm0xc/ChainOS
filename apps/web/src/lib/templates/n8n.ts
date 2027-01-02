import { z } from "zod";

const n8nApiBase = "https://api.n8n.io/api/templates/workflows";
const n8nTimeoutMs = 10_000;
const n8nMaxBytes = 2_000_000;
const n8nHosts = ["n8n.io", "n8n.cloud"];
const stickyNoteType = "n8n-nodes-base.stickyNote";

const parameterBudgetChars = 14_000;
const minNodeParameterChars = 100;
const maxNodeParameterChars = 6000;
const maxDescriptionChars = 3000;
const maxNoteChars = 500;
const maxNotes = 20;

const n8nNodeSchema = z.object({
  name: z.string(),
  type: z.string(),
  parameters: z.record(z.string(), z.unknown()).optional(),
  credentials: z.record(z.string(), z.unknown()).optional(),
  disabled: z.boolean().optional(),
  notes: z.string().optional(),
});

const n8nTargetSchema = z.object({ node: z.string() });

const n8nTemplateSchema = z.object({
  workflow: z.object({
    id: z.number(),
    name: z.string(),
    description: z.string().nullish(),
    workflow: z.object({
      nodes: z.array(n8nNodeSchema),
      connections: z
        .record(
          z.string(),
          z.record(z.string(), z.array(z.array(n8nTargetSchema).nullable()).nullable()),
        )
        .optional(),
    }),
  }),
});

export type N8nTemplate = z.infer<typeof n8nTemplateSchema>["workflow"];

type N8nNode = z.infer<typeof n8nNodeSchema>;

function isN8nHost(hostname: string) {
  return n8nHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

export function n8nTemplateId(reference: string) {
  const trimmed = reference.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !isN8nHost(url.hostname)) return null;
  const segments = url.pathname.split("/").filter(Boolean);
  const found = segments.find(
    (segment, index) =>
      (segments[index - 1] === "workflows" || segments[index - 1] === "templates") &&
      /^\d+(?:-|$)/.test(segment),
  );
  return found ? Number.parseInt(found, 10).toString() : null;
}

function clipText(text: string, maxChars: number) {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}…`;
}

function clippedParameters(parameters: Record<string, unknown>, maxChars: number) {
  const text = JSON.stringify(parameters);
  if (text.length <= maxChars) return { value: parameters, cut: false };
  return { value: { cut: true, size: text.length, preview: text.slice(0, maxChars) }, cut: true };
}

function connectionsOf(template: N8nTemplate) {
  return Object.entries(template.workflow.connections ?? {}).flatMap(([from, kinds]) =>
    Object.entries(kinds).flatMap(([kind, outputs]) =>
      (outputs ?? []).flatMap((targets, output) =>
        (targets ?? []).map((target) => ({
          from,
          output,
          to: target.node,
          ...(kind === "main" ? {} : { kind }),
        })),
      ),
    ),
  );
}

function noteTextOf(node: N8nNode) {
  const content = node.parameters?.content;
  return typeof content === "string" ? content.trim() : "";
}

function describeNodes(nodes: N8nNode[]) {
  const budget = Math.min(
    maxNodeParameterChars,
    Math.max(minNodeParameterChars, Math.floor(parameterBudgetChars / Math.max(nodes.length, 1))),
  );
  const described = nodes.map((node) => {
    const parameters = clippedParameters(node.parameters ?? {}, budget);
    const credentialTypes = Object.keys(node.credentials ?? {});
    return {
      cut: parameters.cut,
      node: {
        name: node.name,
        type: node.type,
        parameters: parameters.value,
        ...(credentialTypes.length > 0 ? { credentialTypes } : {}),
        ...(node.disabled ? { disabled: true } : {}),
        ...(node.notes ? { notes: clipText(node.notes, maxNoteChars) } : {}),
      },
    };
  });
  return {
    nodes: described.map((entry) => entry.node),
    cutNodes: described.filter((entry) => entry.cut).map((entry) => entry.node.name),
  };
}

export function describeN8nTemplate(template: N8nTemplate, onlyNodes?: string[]) {
  const steps = template.workflow.nodes.filter((node) => node.type !== stickyNoteType);
  const wanted = onlyNodes ? new Set(onlyNodes) : null;
  const { nodes, cutNodes } = describeNodes(
    wanted ? steps.filter((node) => wanted.has(node.name)) : steps,
  );
  const cut =
    cutNodes.length > 0
      ? {
          cutNodes,
          cutNotice:
            "The parameters of the nodes in cutNodes were shortened. Call again with nodes set to a few of those names to read them in full.",
        }
      : {};
  if (wanted) {
    const known = new Set(steps.map((node) => node.name));
    const unknownNodes = [...wanted].filter((name) => !known.has(name));
    return { nodes, ...cut, ...(unknownNodes.length > 0 ? { unknownNodes } : {}) };
  }
  const stickyNotes = template.workflow.nodes
    .filter((node) => node.type === stickyNoteType)
    .map(noteTextOf)
    .filter(Boolean)
    .slice(0, maxNotes)
    .map((text) => clipText(text, maxNoteChars));
  return {
    id: template.id,
    name: template.name,
    description: clipText(template.description ?? "", maxDescriptionChars),
    connections: connectionsOf(template),
    ...(stickyNotes.length > 0 ? { stickyNotes } : {}),
    ...cut,
    nodes,
  };
}

async function readCappedText(response: Response) {
  const length = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(length) && length > n8nMaxBytes) {
    throw new Error("The n8n template is too large to read.");
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > n8nMaxBytes) throw new Error("The n8n template is too large to read.");
  return new TextDecoder().decode(buffer);
}

export function parseN8nTemplate(text: string): N8nTemplate {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("n8n sent a template that could not be read.");
  }
  const parsed = n8nTemplateSchema.safeParse(raw);
  if (!parsed.success) throw new Error("n8n sent a template that could not be read.");
  return parsed.data.workflow;
}

export async function fetchN8nTemplate(id: string) {
  let response: Response;
  try {
    response = await fetch(`${n8nApiBase}/${id}`, {
      headers: { Accept: "application/json", "User-Agent": "chainos-n8n-template" },
      signal: AbortSignal.timeout(n8nTimeoutMs),
      redirect: "error",
    });
  } catch {
    throw new Error("n8n could not be reached. Try again in a moment.");
  }
  if (response.status === 404 || response.status === 400)
    throw new Error(`n8n has no template with the id ${id}.`);
  if (!response.ok) throw new Error("n8n could not be reached. Try again in a moment.");
  return parseN8nTemplate(await readCappedText(response));
}

import type { ContextItem } from "./types";

type RouteMatch = { params: unknown; loaderData?: unknown };

function read(value: unknown, path: string[]): string | null {
  let current = value;
  for (const key of path) {
    if (!current || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[key];
  }
  return typeof current === "string" && current ? current : null;
}

function firstOf(values: unknown[], ...paths: string[][]) {
  for (const path of paths) {
    for (const value of values) {
      const found = read(value, path);
      if (found) return found;
    }
  }
  return null;
}

export function viewingOf(matches: RouteMatch[]): ContextItem[] {
  const params = matches.map((match) => match.params);
  const data = matches.map((match) => match.loaderData);
  const items: ContextItem[] = [];

  const projectSlug = firstOf(params, ["projectSlug"]) ?? firstOf(data, ["projectSlug"]);
  if (projectSlug) {
    const own = data.find((value) => read(value, ["slug"]) === projectSlug);
    items.push({
      kind: "project",
      id: projectSlug,
      label: firstOf(data, ["workflow", "project", "name"]) ?? read(own, ["name"]) ?? projectSlug,
    });
  }

  const workflowId = firstOf(params, ["workflowId"]);
  if (workflowId) {
    items.push({
      kind: "workflow",
      id: workflowId,
      label: firstOf(data, ["workflow", "name"], ["workflowName"]) ?? "Workflow",
    });
  }

  const runId = firstOf(params, ["runId"]);
  if (runId) items.push({ kind: "run", id: runId, label: `Run ${runId.slice(-8)}` });

  const templateId = firstOf(params, ["templateId"]);
  if (templateId) {
    items.push({
      kind: "template",
      id: templateId,
      label: firstOf(data, ["template", "name"]) ?? "Template",
    });
  }

  return items.map((item) => ({ ...item, label: item.label.slice(0, 160) }));
}

export function contextKey(item: ContextItem) {
  return `${item.kind}:${item.id}`;
}

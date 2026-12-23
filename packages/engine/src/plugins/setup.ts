import type { JsonValue } from "../graph.ts";

export type SetupPermission = { name: string; access?: "read" | "write" };

export type SetupLink = { label: string; url: string };

export type SetupStep = {
  title: string;
  body: string;
  link?: SetupLink;
  showsPermissions?: boolean;
};

export type SetupNode = { type: string; config: Record<string, JsonValue> };

type NodePermissions =
  | SetupPermission[]
  | ((config: Record<string, JsonValue> | null) => SetupPermission[]);

export type SetupDefinition = {
  always?: SetupPermission[];
  nodes?: Record<string, NodePermissions>;
  steps: SetupStep[] | ((permissions: SetupPermission[]) => SetupStep[]);
};

type SetupInstall = { name: string; plugin: { id: string }; setup: SetupDefinition };

export function scopes(...names: string[]): SetupPermission[] {
  return names.map((name) => ({ name }));
}

export function read(...names: string[]): SetupPermission[] {
  return names.map((name) => ({ name, access: "read" }));
}

export function write(...names: string[]): SetupPermission[] {
  return names.map((name) => ({ name, access: "write" }));
}

function mergePermissions(permissions: SetupPermission[]) {
  const merged = new Map<string, SetupPermission>();
  for (const permission of permissions) {
    const existing = merged.get(permission.name);
    if (!existing || permission.access === "write") merged.set(permission.name, permission);
  }
  return [...merged.values()];
}

function permissionsOf(needed: NodePermissions, config: Record<string, JsonValue> | null) {
  return typeof needed === "function" ? needed(config) : needed;
}

export function nodePermissionsOf(install: SetupInstall, node: SetupNode) {
  const prefix = `${install.plugin.id}.`;
  const needed = node.type.startsWith(prefix)
    ? install.setup.nodes?.[node.type.slice(prefix.length)]
    : undefined;
  return needed ? mergePermissions(permissionsOf(needed, node.config)) : [];
}

export function setupOf(install: SetupInstall, nodes?: SetupNode[]) {
  const { always = [], nodes: byNode = {}, steps } = install.setup;
  const needed = nodes
    ? nodes.flatMap((node) => nodePermissionsOf(install, node))
    : Object.values(byNode).flatMap((item) => permissionsOf(item, null));
  const permissions = mergePermissions([...always, ...needed]);
  return {
    permissions,
    steps: typeof steps === "function" ? steps(permissions) : steps,
  };
}

export function permissionLabelOf({ name, access }: SetupPermission) {
  if (!access) return name;
  return `${name}: ${access === "write" ? "Read and write" : "Read-only"}`;
}

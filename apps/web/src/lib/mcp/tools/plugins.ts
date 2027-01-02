import { installs, plugins as registeredPlugins } from "@repo/engine/registry";
import { z } from "zod";

import { resolveProject } from "~/lib/mcp/context";
import { defineTool } from "~/lib/mcp/define-tool";
import { setupInstructionsOf } from "~/lib/mcp/setup-steps";
import { pluginNameSchema } from "~/lib/plugins/schemas";
import * as plugins from "~/lib/plugins/service";
import { setupGuideUrlOf } from "~/lib/plugins/setup-guide";

import { additive, destructive, idempotent, projectRef, readOnly } from "./shared";

const installedPluginId = z
  .string()
  .min(1)
  .describe("Id of an installed plugin, as returned by list_plugins.");

const valuesInput = z
  .record(z.string().max(64), z.string().max(8192))
  .describe(
    "The setup values, keyed by field name. list_plugins names the fields each setup takes.",
  );

const testInput = z
  .boolean()
  .default(true)
  .describe("Check the values against the service first, and save nothing if the check fails.");

const reachesService = { ...additive, openWorldHint: true } as const;

function setupsOf(pluginId: string) {
  return installs.filter((item) => item.plugin.id === pluginId);
}

function setupOf(pluginId: string, type: string | undefined) {
  const setups = setupsOf(pluginId);
  if (setups.length === 0) {
    throw new Error(
      `${pluginId} is not a plugin that can be installed. Call list_plugins to see them.`,
    );
  }
  const names = setups.map((item) => item.name).join(", ");
  if (!type) {
    if (setups.length === 1 && setups[0]) return setups[0];
    throw new Error(
      `${pluginId} can be set up in more than one way. Pass type as one of: ${names}.`,
    );
  }
  const found = setups.find((item) => item.name === type);
  if (!found) throw new Error(`${pluginId} has no setup called ${type}. Use one of: ${names}.`);
  return found;
}

function freeNameOf(label: string, takenNames: string[]) {
  if (!takenNames.includes(label)) return label;
  let count = 2;
  while (takenNames.includes(`${label} ${count}`)) count++;
  return `${label} ${count}`;
}

async function installedOrThrow(userId: string, projectId: string, id: string) {
  const rows = await plugins.listPlugins(userId, projectId);
  const found = rows.find((row) => row.id === id);
  if (!found) {
    throw new Error(
      "This project has no installed plugin with that id. Call list_plugins to see them.",
    );
  }
  return found;
}

async function checkValues(
  userId: string,
  input: { projectId: string; plugin: string; type: string; values: Record<string, string> },
) {
  const result = await plugins.testPlugin(userId, input);
  if (!result.ok) throw new Error(`The check failed, so nothing was saved. ${result.message}`);
  return result.message;
}

export const pluginTools = [
  defineTool({
    name: "list_plugins",
    title: "List plugins",
    description:
      "List the plugins a project can install, with the setups each offers and the fields a setup takes, and the plugins already installed with their ids and the workflows using them. A plugin’s nodes can be added to a workflow before it is installed, but they run only once it is; list_node_types with plugin lists them. Saved values are never shown. A setup with signsHttpRequests can also be picked as the credential of an HTTP Request node, to call an endpoint the plugin has no node for; the http-credentials plugin has no nodes and exists only for that. Pass plugin to get only that one, with the steps, links and permissions for setting it up.",
    scope: "chainos:read",
    input: z.object({
      project: projectRef,
      plugin: z
        .string()
        .max(64)
        .optional()
        .describe("A plugin id such as github. Adds the setup steps and permissions."),
    }),
    annotations: readOnly,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const installed = await plugins.listPlugins(context.userId, found.id);
      const available = registeredPlugins
        .filter((plugin) => !plugin.isCore && setupsOf(plugin.id).length > 0)
        .filter((plugin) => !args.plugin || plugin.id === args.plugin)
        .map((plugin) => ({
          plugin: plugin.id,
          name: plugin.name,
          description: plugin.description,
          isInstalled: installed.some((row) => row.plugin === plugin.id),
          setups: setupsOf(plugin.id).map((setup) => ({
            type: setup.name,
            label: setup.label,
            description: setup.description,
            setupGuide: setupGuideUrlOf(setup.setupGuide),
            canBeChecked: Boolean(setup.test),
            signsHttpRequests: Boolean(setup.httpAuth),
            connectsInApp: Boolean(setup.oauth),
            fields: setup.fields.map((field) => ({
              name: field.name,
              label: field.label,
              isSecret: field.kind === "secret",
              isOptional: field.optional ?? false,
              help: field.help,
              example: field.placeholder,
              ...(field.kind === "select" ? { options: field.options } : {}),
            })),
            ...(args.plugin ? { instructions: setupInstructionsOf(setup) } : {}),
          })),
        }));
      if (args.plugin && available.length === 0) {
        throw new Error(
          `${args.plugin} is not a plugin that can be installed. Call list_plugins without plugin to see them.`,
        );
      }
      return {
        available,
        installed: args.plugin ? installed.filter((row) => row.plugin === args.plugin) : installed,
      };
    },
  }),
  defineTool({
    name: "install_plugin",
    title: "Install a plugin",
    description:
      "Install a plugin in a project so its nodes can run in that project’s workflows, or save an HTTP credential (plugin http-credentials) that an HTTP Request node can sign with. Pass the plugin, the setup type when it offers more than one, and the values that setup needs; ask the user for credentials instead of inventing them. The values are stored encrypted and cannot be read back. A plugin can be installed more than once under different names. Nodes added before the install do not pick it up by themselves: set the returned id as their plugin field with update_node, or as the credential field of an HTTP Request node that waits for it.",
    scope: "chainos:secrets",
    input: z.object({
      project: projectRef,
      plugin: z.string().min(1).max(64).describe("Plugin id from list_plugins, such as discord."),
      type: z
        .string()
        .min(1)
        .max(64)
        .optional()
        .describe("Which setup to use. Needed only when the plugin offers more than one."),
      name: pluginNameSchema
        .optional()
        .describe("What to call it in the project. Defaults to the setup label."),
      values: valuesInput,
      test: testInput,
    }),
    annotations: reachesService,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const setup = setupOf(args.plugin, args.type);
      if (setup.oauth) {
        throw new Error(
          `${setup.label} signs in through the browser, so it cannot be installed from here. Ask the user to open the project’s Plugins page and add it there.`,
        );
      }
      const target = {
        projectId: found.id,
        plugin: args.plugin,
        type: setup.name,
        values: args.values,
      };
      const checked = args.test && setup.test ? await checkValues(context.userId, target) : null;
      const existing = await plugins.listPlugins(context.userId, found.id);
      const name =
        args.name ??
        freeNameOf(
          setup.label,
          existing.map((row) => row.name),
        );
      const created = await plugins.createPlugin(context.userId, { ...target, name });
      return {
        installed: true,
        id: created.id,
        name,
        plugin: args.plugin,
        type: setup.name,
        check: checked ?? "Not checked.",
      };
    },
  }),
  defineTool({
    name: "update_plugin",
    title: "Change an installed plugin",
    description:
      "Rename an installed plugin, replace its saved values, or both. New values replace all the old ones, so pass every field the setup needs. Nodes that use it keep working under the new name and values.",
    scope: "chainos:secrets",
    input: z.object({
      project: projectRef,
      installedPluginId,
      name: pluginNameSchema.optional(),
      values: valuesInput.optional(),
      test: testInput,
    }),
    annotations: { ...idempotent, openWorldHint: true },
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const current = await installedOrThrow(context.userId, found.id, args.installedPluginId);
      if (!args.name && !args.values) throw new Error("Pass a name, values or both to change.");
      const checked =
        args.values && args.test
          ? await checkValues(context.userId, {
              projectId: found.id,
              plugin: current.plugin,
              type: current.type,
              values: args.values,
            })
          : null;
      const updated = await plugins.updatePlugin(context.userId, {
        installedPluginId: current.id,
        name: args.name,
        values: args.values,
      });
      return { updated: true, ...updated, check: checked ?? "Not checked." };
    },
  }),
  defineTool({
    name: "test_plugin",
    title: "Check an installed plugin",
    description:
      "Check that an installed plugin’s saved values still work by calling the service it signs in to.",
    scope: "chainos:read",
    input: z.object({ project: projectRef, installedPluginId }),
    annotations: { ...readOnly, openWorldHint: true },
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const current = await installedOrThrow(context.userId, found.id, args.installedPluginId);
      return plugins.testPlugin(context.userId, { installedPluginId: current.id });
    },
  }),
  defineTool({
    name: "remove_plugin",
    title: "Remove an installed plugin",
    description:
      "Remove an installed plugin from a project and delete its saved values. This is refused while a workflow in the project still uses its nodes, in the draft or the published version; remove those nodes first, and publish again if the workflow is published.",
    scope: "chainos:secrets",
    input: z.object({ project: projectRef, installedPluginId }),
    annotations: destructive,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const current = await installedOrThrow(context.userId, found.id, args.installedPluginId);
      await plugins.deletePlugin(context.userId, current.id);
      return { removed: true, id: current.id, name: current.name };
    },
  }),
];

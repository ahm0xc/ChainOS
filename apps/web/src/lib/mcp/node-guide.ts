import {
  defaultConfigOf,
  installOf,
  nodeDefinitions,
  outputHandlesOf,
} from "@repo/engine/registry";
import { z } from "zod";

import { isNodeAvailable } from "~/lib/plugins/availability";

export const expressionGuide = [
  "Text fields accept templates: {{ expression }}. The expression is JavaScript.",
  "In an expression you can read:",
  "- trigger: what started the run (see the trigger node result).",
  "- nodes.<key>: the result of an earlier node, for example nodes.http_1.body.items.",
  "- secrets.<NAME>: a project secret, for example Bearer {{ secrets.API_KEY }}.",
  "Nodes from a plugin other than core have a type of <plugin>.<node>. A node can be used only when the plugin setup it needs is installed in the project. A node with a plugin field needs the id of an installed plugin of the type named in requiresPlugin; list_node_types and list_plugins give the ids, and install_plugin adds one.",
  "An HTTP Request node signs its request with a saved credential when its credential field holds the id of an installed plugin listed in that node type's acceptsCredential. Prefer this to a secret in a header. A credential is sent only to hosts within its sendsToAtMost, which for an HTTP credential are the allowed domains it was saved with, and only over https; a request to any other host fails before it is sent. Saved values cannot be read. install_plugin with plugin http-credentials saves a bearer token, basic auth, a header, a query parameter or an OAuth2 client; an OAuth2 sign-in is added by the user in the app. Leave credential empty for no authentication.",
  "- loop.item and loop.index: the current item inside a Loop each branch.",
  "- fromAI(name, description, type, default): in a node connected to an AI Agent's tools output, the argument the agent passes when it calls that node as a tool. The agent sees each fromAI name as a parameter; type is string, number, integer, boolean, object or array, and a default makes it optional. A tool node cannot connect onward; its result goes back to the agent.",
  "- run.id, run.resumeUrl and run.resumeFormUrl: this run, the address that resumes it at a Wait node set to a webhook call, and the page that resumes it at a Wait node set to a form.",
  "- today(), daysAgo(n), monthStart(monthsAgo) and monthEnd(monthsAgo): a date as YYYY-MM-DD, relative to the day the run started. daysAgo(1) is yesterday, monthStart(1) and monthEnd(1) span last month. On a Schedule Trigger the day is the scheduled day in the schedule's time zone; on other triggers it is the current UTC day.",
  "A field holding only one expression keeps the value type (object, number, list); mixed text becomes a string.",
  "The Code node body is plain JavaScript with the same names available; return the value the node outputs.",
  "Every workflow needs one trigger. Nodes run in connection order; an If, Switch or Loop picks which outputs continue.",
  'onError "continue" lets the run go on when a node fails; its result is then { error }. onError "errorOutput" adds an error output: a failure follows it with { error } and the normal outputs are skipped.',
  "Stop and Error fails the run on purpose with its message.",
  "A workflow with an Error Trigger can be set as another workflow's error workflow (set_error_workflow). It runs when that workflow fails, except for runs started by hand.",
  "A node may set retry { maxTries 2-5, waitMs 0-5000 } to try again after failing, and timeoutMs (1000-3600000) to fail when it runs too long.",
  "A node connected to an AI Agent's tools output may set needsApproval true. The run then pauses with waitingFor.kind approval each time the agent calls it, until resume_run is sent decision approve or reject.",
].join("\n");

export type InstalledPluginRef = { id: string; name: string; plugin: string; type: string };

function credentialsOf(installedPlugins: InstalledPluginRef[]) {
  return installedPlugins.flatMap((item) => {
    const install = installOf(item.plugin, item.type);
    if (!install?.httpAuth) return [];
    const isOpen = install.plugin.hosts.includes("*");
    return [
      {
        id: item.id,
        name: item.name,
        plugin: item.plugin,
        type: item.type,
        sendsToAtMost: isOpen ? "the domains saved with it" : install.plugin.hosts.join(", "),
      },
    ];
  });
}

export function nodeTypeGuide(installedPlugins: InstalledPluginRef[]) {
  const available = nodeDefinitions.filter((definition) =>
    isNodeAvailable(definition.type, installedPlugins),
  );
  return available.map((definition) => ({
    type: definition.type,
    plugin: definition.plugin.id,
    version: definition.version,
    label: definition.label,
    description: definition.description,
    category: definition.category,
    isTrigger: definition.isTrigger,
    triggerKind: definition.trigger?.kind,
    keyPrefix: definition.keyPrefix,
    outputs:
      definition.docs.outputs ??
      outputHandlesOf(definition.type, defaultConfigOf(definition.type))
        .map((handle) => handle.id)
        .join(", "),
    result: definition.docs.result ?? "",
    requiresPlugin: definition.install
      ? {
          plugin: definition.install.plugin.id,
          type: definition.install.name,
          label: definition.install.label,
          installed: installedPlugins
            .filter(
              (item) =>
                item.plugin === definition.install?.plugin.id &&
                item.type === definition.install?.name,
            )
            .map((item) => ({ id: item.id, name: item.name })),
        }
      : undefined,
    acceptsCredential: definition.credentialField
      ? { field: definition.credentialField, installed: credentialsOf(installedPlugins) }
      : undefined,
    fields: definition.fields.map((field) => ({
      name: field.name,
      label: field.label,
      kind: field.kind,
      help: field.help,
      example: field.placeholder,
      onlyWhen: field.showWhen,
      options: field.kind === "select" ? field.options.map((option) => option.value) : undefined,
    })),
    configSchema: z.toJSONSchema(definition.config, { io: "input" }),
  }));
}

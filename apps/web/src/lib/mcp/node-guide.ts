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
  "- loop.item, loop.index and loop.items: inside a Loop each branch, the current item, the number of the pass from 0, and every item of the pass (more than one when the Loop has a batchSize above 1). In a Loop with mode until, loop.item is null and loop.index counts the passes.",
  "- fromAI(name, description, type, default): in a node connected to an AI Agent's tools output, the argument the agent passes when it calls that node as a tool. The agent sees each fromAI name as a parameter; type is string, number, integer, boolean, object or array, and a default makes it optional. A tool node cannot connect onward; its result goes back to the agent.",
  "- run.id, run.resumeUrl and run.resumeFormUrl: this run, the address that resumes it at a Wait node set to a webhook call, and the page that resumes it at a Wait node set to a form.",
  "- today(), daysAgo(n), monthStart(monthsAgo) and monthEnd(monthsAgo): a date as YYYY-MM-DD, relative to the day the run started. daysAgo(1) is yesterday, monthStart(1) and monthEnd(1) span last month. On a Schedule Trigger the day is the scheduled day in the schedule's time zone; on other triggers it is the current day in the project's time zone.",
  "A field holding only one expression keeps the value type (object, number, list); mixed text becomes a string.",
  "The Code node body is plain JavaScript with the same names available; return the value the node outputs.",
  "Every workflow needs one trigger. Nodes run in connection order; an If, Switch or Loop picks which outputs continue.",
  "A node with several incoming connections runs once: it waits until every connection's source has run or been skipped, and runs if at least one of them led to it. It does not receive their data; it reads nodes.<key> as usual, and a node on a branch that was skipped is undefined.",
  "To combine what branches returned, use a Merge node. Each entry of its config.inputs is a named input that takes one connection: connect with toInput set to the input's id or name. Its mode decides the result: append (one list), object ({ <input name>: value }), match (join items on a field, with keep for inner, outer and left joins), position, combinations, or choose (pass one input through, by default the first that arrived, which gives whichever side of an If ran). An input whose branch was skipped, or whose node failed with onError continue, did not arrive; config.missing decides whether the Merge uses the rest (ignore, the default), skips itself (skip) or fails (fail).",
  'If (mode conditions) and Switch (mode rules) take conditions: a list of { id, left, type, operator, right }, where left and right accept templates, type is string, number, date, boolean, list or object, and the config schema of the node lists the fields. Operators: every type has exists, notExists, isEmpty, isNotEmpty (these take no right value); string adds equals, notEquals, contains, notContains, startsWith, notStartsWith, endsWith, notEndsWith, regex, notRegex; number adds equals, notEquals, gt, lt, gte, lte; date adds equals, notEquals, after, before, afterOrEquals, beforeOrEquals; boolean adds isTrue, isFalse, equals, notEquals; list adds contains, notContains, lengthEquals, lengthNotEquals, lengthGt, lengthLt, lengthGte, lengthLte. combinator and/or joins them, caseSensitive "no" ignores case, and looseTypes "yes" converts a value to the chosen type instead of failing.',
  "A Stop Loop node (stop_loop) after a Loop's each output ends that loop after the current pass; put it behind an If to stop early. The Loop's done output then runs with the results so far.",
  'onError "continue" lets the run go on when a node fails; its result is then { error }. onError "errorOutput" adds an error output: a failure follows it with { error } and the normal outputs are skipped.',
  "List nodes (Filter, Sort, Limit, Aggregate, Summarize, Split Out, Remove Duplicates) read a list from their items field, for example {{ nodes.http_1.body.items }}, and output the new list, so the next one reads {{ nodes.filter_1 }}. Compare Datasets reads two lists from inputA and inputB. A node has no item stream: fields that name a field of an item take a plain name such as status or customer.email, not an expression.",
  "Stop and Error fails the run on purpose with its message.",
  "A workflow with an Error Trigger can be set as another workflow's error workflow (set_error_workflow). It runs when that workflow fails, except for runs started by hand.",
  'A node may set retry { maxTries 2-10, waitMs, backoff "fixed" | "linear" | "exponential", maxWaitMs, jitter, on "transient" | "rejected" | "any" } to try again after failing, and timeoutMs (1000-3600000) to fail a try that runs too long. on "transient" skips errors a retry cannot fix, such as a 400 or 404; on "rejected" retries only requests the service turned away, for nodes that must not act twice. Left out, on keeps the node\'s current mode, or starts as "rejected" on plugin actions and HTTP Requests other than GET and as "transient" on other nodes. Retries replace the HTTP Request node\'s own Retries field. Each try shows in the step\'s attempts, and a run waiting for its next try has waitingFor.kind retry.',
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
    inputs: definition.docs.inputs,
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
      maxRows: field.kind === "rows" ? field.max : undefined,
      columns:
        field.kind === "rows"
          ? field.columns.map((column) => ({
              name: column.name,
              label: column.label,
              example: column.kind === "text" ? column.placeholder : undefined,
              options:
                column.kind === "select" ? column.options.map((option) => option.value) : undefined,
            }))
          : undefined,
    })),
    configSchema: z.toJSONSchema(definition.config, { io: "input" }),
  }));
}

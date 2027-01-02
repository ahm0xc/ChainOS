import { workflowGraphSchema } from "@repo/engine/graph";
import type { WorkflowGraph } from "@repo/engine/graph";
import { nodeOf } from "@repo/engine/registry";
import { nextRunsOf, pollIntervalOf, scheduleOf } from "@repo/engine/schedule";
import { validateGraph } from "@repo/engine/validate";
import { z } from "zod";

import { env } from "~/env";
import { resolveProject } from "~/lib/mcp/context";
import { defineTool } from "~/lib/mcp/define-tool";
import {
  applyOperations,
  configIssues,
  graphOperation,
  installChoiceIssues,
  placeholderIssues,
} from "~/lib/mcp/graph-edit";
import { needsSetupOf } from "~/lib/mcp/needs-setup";
import {
  expressionGuide,
  maxNodeSearchResults,
  maxNodeTypesPerCall,
  nodeTypeGuideFor,
  nodeTypeOverview,
  pluginNodeTypes,
  searchNodeTypes,
} from "~/lib/mcp/node-guide";
import { annotationNoticeOf } from "~/lib/mcp/untrusted";
import { installedPluginOptionsOf } from "~/lib/plugins/service";
import { timeZoneOf } from "~/lib/projects/service";
import { liveSchedulesOf } from "~/lib/runner/schedules";
import { nodesInSection, sectionsOf } from "~/lib/workflows/annotations";
import { workflowNameSchema } from "~/lib/workflows/schemas";
import * as workflows from "~/lib/workflows/service";

import { additive, destructive, idempotent, projectRef, readOnly, workflowId } from "./shared";

const origin = new URL(env.BETTER_AUTH_URL).origin;

export function issuesOf(graph: WorkflowGraph) {
  return [...validateGraph(graph), ...configIssues(graph), ...placeholderIssues(graph)];
}

export function triggerUrls(triggers: { nodeId: string; token: string; type: string }[]) {
  return {
    webhooks: triggers
      .filter((trigger) => trigger.type !== "form")
      .map((trigger) => ({
        nodeId: trigger.nodeId,
        url: `${origin}/api/hooks/${trigger.token}`,
        testUrl: `${origin}/api/hooks/test/${trigger.token}`,
      })),
    forms: triggers
      .filter((trigger) => trigger.type === "form")
      .map((trigger) => ({
        nodeId: trigger.nodeId,
        url: `${origin}/f/${trigger.token}`,
        testUrl: `${origin}/f/test/${trigger.token}`,
      })),
  };
}

function editorUrlOf(found: { id: string; project: { slug: string } }) {
  return `${origin}/p/${found.project.slug}/${found.id}`;
}

function draftPollsOf(graph: WorkflowGraph) {
  return graph.nodes.flatMap((node) => {
    const minutes = nodeOf(node.type)?.pollMinutes(node.config) ?? null;
    return minutes === null
      ? []
      : [{ nodeId: node.id, key: node.key, kind: "poll", everyMinutes: pollIntervalOf(minutes) }];
  });
}

function draftSchedulesOf(graph: WorkflowGraph) {
  const now = new Date();
  const schedules = graph.nodes
    .filter((node) => node.type === "schedule_trigger")
    .map((node) => {
      try {
        const schedule = scheduleOf(node.config);
        return {
          nodeId: node.id,
          key: node.key,
          ...schedule,
          nextRuns: nextRunsOf(schedule, now, 3).map((date) => date.toISOString()),
        };
      } catch (error) {
        return {
          nodeId: node.id,
          key: node.key,
          error: error instanceof Error ? error.message : "The schedule is not valid.",
        };
      }
    });
  return [...schedules, ...draftPollsOf(graph)];
}

function outline(graph: WorkflowGraph) {
  const keyOf = new Map(graph.nodes.map((node) => [node.id, node.key]));
  return {
    nodes: graph.nodes.map((node) => ({ id: node.id, key: node.key, type: node.type })),
    sections: sectionsOf(graph).map((section) => ({
      id: section.id,
      title: section.title,
      nodes: nodesInSection(graph, section).map((node) => node.key),
    })),
    notes: (graph.annotations ?? []).flatMap((annotation) =>
      annotation.kind === "note" ? [{ id: annotation.id, text: annotation.text }] : [],
    ),
    connections: graph.edges.map((edge) => ({
      from: keyOf.get(edge.source) ?? edge.source,
      output: edge.sourceHandle,
      to: keyOf.get(edge.target) ?? edge.target,
      ...(edge.targetHandle === undefined ? {} : { input: edge.targetHandle }),
    })),
  };
}

async function workflowView(userId: string, id: string) {
  const found = await workflows.getWorkflow(userId, id);
  return {
    id: found.id,
    name: found.name,
    isActive: found.isActive,
    project: found.project,
    editorUrl: editorUrlOf(found),
    revision: found.draftRevision,
    published: found.published
      ? {
          version: found.published.version,
          hasUnpublishedChanges: found.published.hash !== found.draftHash,
        }
      : null,
    graph: found.draftGraph,
    ...annotationNoticeOf(found.draftGraph),
    issues: issuesOf(found.draftGraph),
    needsSetup: needsSetupOf(found.draftGraph, { ...found, editorUrl: editorUrlOf(found) }),
    ...triggerUrls(found.triggers),
    schedules: draftSchedulesOf(found.draftGraph),
    liveSchedules: await liveSchedulesOf(found.id),
    secretNames: found.secretNames,
    installedPlugins: found.installedPlugins,
    otherWorkflows: found.workflows,
  };
}

async function saveGraph(
  userId: string,
  id: string,
  revision: number | undefined,
  graph: WorkflowGraph,
) {
  const current = await workflows.getWorkflow(userId, id);
  if (revision !== undefined && revision !== current.draftRevision) {
    throw new Error(
      `The workflow changed since revision ${revision} (it is now ${current.draftRevision}). Call get_workflow and try again.`,
    );
  }
  const parsed = workflowGraphSchema.parse(graph);
  const saved = await workflows.saveDraft(userId, {
    workflowId: id,
    revision: current.draftRevision,
    graph: parsed,
  });
  return { saved, parsed };
}

const operationsInput = z
  .array(graphOperation)
  .min(1)
  .max(100)
  .describe("Changes applied in order, all or nothing.");

export const workflowTools = [
  defineTool({
    name: "search_node_types",
    title: "Search node types",
    description: [
      "Find the node types and plugins for a job by searching every plugin, installed or not. Search instead of listing: it is the cheapest way to find a node.",
      "query is a few plain words: the service, the action or both, such as discord send message, google sheets append row, new stripe payment or loop. A result matching more of the words comes first.",
      "plugins are the matching plugins, each with how many node types it has and whether it is installed in the project; list_node_types with plugin lists all the nodes of one. nodeTypes are the matching nodes with a line about each; list_node_types with types returns their fields and config JSON Schema, which you need before adding one.",
      "A node can be added to a workflow before its plugin is installed: requiresPlugin.installed lists the installed plugins that fit it, and empty means the user connects one afterwards.",
    ].join(" "),
    scope: "chainos:read",
    input: z.object({
      project: projectRef,
      query: z.string().min(1).max(200).describe("A few words, such as slack send message."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(maxNodeSearchResults)
        .optional()
        .describe(`How many node types to return, up to ${maxNodeSearchResults}. 10 by default.`),
    }),
    annotations: readOnly,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const installedPlugins = await installedPluginOptionsOf(found.id);
      const result = searchNodeTypes(args.query, installedPlugins, args.limit);
      return result.plugins.length + result.nodeTypes.length > 0
        ? result
        : { ...result, hint: "Nothing matched. Try the name of the service or a simpler word." };
    },
  }),
  defineTool({
    name: "list_node_types",
    title: "List node types",
    description: [
      "How {{ expressions }} work, and the node types a workflow can use. Read it once before building or editing a workflow. To find a node for a job, use search_node_types instead of reading lists.",
      "Without plugin or types it returns expressions, builtIn (the built-in nodes with a line about each) and installedPlugins (the plugins installed in the project that have nodes).",
      "Pass plugin to list every node type of one plugin with a line about each; core is the built-in plugin. Pass types to get the fields, outputs, result shape and config JSON Schema of the node types you name, which you need before adding one. Both work for every plugin, installed or not.",
      "A plugin node can be added to a workflow before its plugin is installed: the user connects the plugin afterwards, and until then the workflow lists it in needsSetup and cannot be published. requiresPlugin.installed lists the installed plugins whose id fits the node's plugin field; empty means none is connected yet.",
      "triggerKind is manual, schedule, form, webhook or poll; a poll trigger checks a service for new items on a timer and starts one run per new item, with that item as trigger. A node type with acceptsCredential, such as http_request, lists the installed plugins whose id can go in its credential field to sign the request; their values are never returned.",
    ].join(" "),
    scope: "chainos:read",
    input: z.object({
      project: projectRef,
      plugin: z
        .string()
        .min(1)
        .max(64)
        .optional()
        .describe(
          "A plugin id such as discord, or core. Returns the short list of its node types.",
        ),
      types: z
        .array(z.string().min(1).max(128))
        .min(1)
        .max(maxNodeTypesPerCall)
        .optional()
        .describe(
          "Node types such as discord.send_message. Returns their fields and config JSON Schema.",
        ),
    }),
    annotations: readOnly,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const installedPlugins = await installedPluginOptionsOf(found.id);
      if (args.types) return { nodeTypes: nodeTypeGuideFor(args.types, installedPlugins) };
      if (args.plugin) return pluginNodeTypes(args.plugin, installedPlugins);
      return { expressions: expressionGuide, ...nodeTypeOverview(installedPlugins) };
    },
  }),
  defineTool({
    name: "list_workflows",
    title: "List workflows",
    description:
      "List workflows, newest change first, with whether each is published and on, and its last run. Pass a project to list only that project.",
    scope: "chainos:read",
    input: z.object({ project: projectRef.optional() }),
    annotations: readOnly,
    run: async (context, args) => {
      const slug = args.project
        ? (await resolveProject(context.userId, args.project)).slug
        : undefined;
      return { workflows: await workflows.listWorkflows(context.userId, slug) };
    },
  }),
  defineTool({
    name: "get_workflow",
    title: "Get a workflow",
    description:
      "Get a workflow draft: its graph (nodes with config, connections, and annotations, which are the sticky notes and sections people see on the canvas), revision, published version, validation issues, webhook URLs, form URLs, schedules, the secret names it can use and the installed plugins its nodes can pick. needsSetup lists what the user still has to connect before the workflow can run: the plugins its nodes wait for, with the nodes waiting and any installed plugin that already fits, and the secrets it reads that are not saved; setupUrl opens the workflow with its Set up panel. schedules previews the next runs of the draft; liveSchedules lists the schedules that are actually armed, which exist only while the workflow is published and on. liveSchedules also lists poll triggers (kind poll), which check a service for new items on a timer and start one run per new item; lastError is the error from their last check, or null.",
    scope: "chainos:read",
    input: z.object({ workflowId }),
    annotations: readOnly,
    run: (context, args) => workflowView(context.userId, args.workflowId),
  }),
  defineTool({
    name: "create_workflow",
    title: "Create a workflow",
    description:
      "Create a workflow in a project, optionally building its graph in the same call with the operations edit_workflow takes. It starts as an unpublished draft that is off. Nodes of a plugin that is not installed yet can be added; needsSetup in the result lists what the user has to connect.",
    scope: "chainos:write",
    input: z.object({
      project: projectRef,
      name: workflowNameSchema.optional(),
      operations: operationsInput.optional(),
    }),
    annotations: additive,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const installedPlugins = await installedPluginOptionsOf(found.id);
      const edit = applyOperations(
        { nodes: [], edges: [] },
        args.operations ?? [],
        installedPlugins,
        timeZoneOf(found),
      );
      const created = await workflows.createWorkflow(context.userId, {
        projectId: found.id,
        name: args.name,
        graph: workflowGraphSchema.parse(edit.graph),
      });
      return { changes: edit.changes, ...(await workflowView(context.userId, created.id)) };
    },
  }),
  defineTool({
    name: "edit_workflow",
    title: "Edit a workflow",
    description: [
      "Change a workflow draft with a list of operations: add_node, update_node, remove_node, connect, disconnect, and for documentation add_note, update_note, remove_note, add_section, update_section, remove_section, and tidy.",
      "Refer to nodes by id or key. New nodes get a key and position automatically; use after to connect and place a node after another one.",
      "A node may come from a plugin that is not installed in the project yet: add it with its plugin field left out and fill in the rest of its settings. A new node picks the installed plugin by itself when exactly one fits. needsSetup in the result lists the plugins and secrets the user still has to connect, and setupUrl is where they do it.",
      "A Merge node has named inputs, listed in its config.inputs. Connect to one with toInput set to the input's id or name; without it the first input that has no connection is used. Each input takes one connection.",
      "Notes and sections never run and do not change what the workflow does. A note is Markdown text on the canvas; a section is a titled frame around the nodes of one part of the workflow, such as Authentication or Emailing. Add the nodes first, then add_section with nodes listing them so the frame fits, then finish with a tidy operation: it lays the nodes out again in run order, gives every section its own space so frames do not overlap, and keeps each note beside the node or section it was next to. A node belongs to a section when it sits inside its frame. In a workflow of more than a few nodes, and in any workflow meant to become a template, add a note saying what the workflow does and group its parts into sections.",
      "Pass the revision from get_workflow to avoid overwriting someone else's change. The draft is saved; publish it with publish_workflow.",
    ].join(" "),
    scope: "chainos:write",
    input: z.object({
      workflowId,
      revision: z.number().int().optional(),
      operations: operationsInput,
    }),
    annotations: additive,
    run: async (context, args) => {
      const current = await workflows.getWorkflow(context.userId, args.workflowId);
      const edit = applyOperations(
        current.draftGraph,
        args.operations,
        current.installedPlugins,
        timeZoneOf(current.project),
      );
      const { saved, parsed } = await saveGraph(
        context.userId,
        args.workflowId,
        args.revision,
        edit.graph,
      );
      return {
        revision: saved.revision,
        changes: edit.changes,
        issues: issuesOf(parsed),
        needsSetup: needsSetupOf(parsed, { ...current, editorUrl: editorUrlOf(current) }),
        ...outline(parsed),
        ...annotationNoticeOf(current.draftGraph, parsed),
        ...triggerUrls(saved.triggers),
        schedules: draftSchedulesOf(parsed),
      };
    },
  }),
  defineTool({
    name: "replace_workflow_graph",
    title: "Replace a workflow graph",
    description:
      "Overwrite the whole draft graph, including its notes and sections: annotations left out of the new graph are removed. Prefer edit_workflow; use this only to rewrite a workflow from scratch. Requires the current revision. A node of a plugin that is not installed yet keeps its plugin field empty; needsSetup in the result lists what the user has to connect.",
    scope: "chainos:write",
    input: z.object({
      workflowId,
      revision: z.number().int(),
      graph: workflowGraphSchema,
    }),
    annotations: { ...destructive, idempotentHint: true },
    run: async (context, args) => {
      const current = await workflows.getWorkflow(context.userId, args.workflowId);
      const problems = [
        ...configIssues(args.graph),
        ...installChoiceIssues(args.graph, current.installedPlugins),
      ];
      if (problems.length > 0) throw new Error(problems.map((issue) => issue.message).join("\n"));
      const { saved, parsed } = await saveGraph(
        context.userId,
        args.workflowId,
        args.revision,
        args.graph,
      );
      return {
        revision: saved.revision,
        issues: issuesOf(parsed),
        needsSetup: needsSetupOf(parsed, { ...current, editorUrl: editorUrlOf(current) }),
        ...outline(parsed),
        ...annotationNoticeOf(parsed),
      };
    },
  }),
  defineTool({
    name: "validate_workflow",
    title: "Check a workflow",
    description:
      "List the problems that would stop the draft from being published, and in needsSetup the plugins and secrets the user still has to connect.",
    scope: "chainos:read",
    input: z.object({ workflowId }),
    annotations: readOnly,
    run: async (context, args) => {
      const found = await workflows.getWorkflow(context.userId, args.workflowId);
      const issues = issuesOf(found.draftGraph);
      return {
        valid: issues.length === 0,
        issues,
        needsSetup: needsSetupOf(found.draftGraph, { ...found, editorUrl: editorUrlOf(found) }),
      };
    },
  }),
  defineTool({
    name: "rename_workflow",
    title: "Rename a workflow",
    description: "Change a workflow name.",
    scope: "chainos:write",
    input: z.object({ workflowId, name: workflowNameSchema }),
    annotations: idempotent,
    run: (context, args) => workflows.renameWorkflow(context.userId, args.workflowId, args.name),
  }),
  defineTool({
    name: "duplicate_workflow",
    title: "Duplicate a workflow",
    description:
      "Copy a workflow draft into a new workflow in the same project, named after the original with (copy) added. The copy is an unpublished draft that is off, with its own webhook and form URLs. Runs and the published version are not copied.",
    scope: "chainos:write",
    input: z.object({ workflowId }),
    annotations: additive,
    run: async (context, args) => {
      const created = await workflows.duplicateWorkflow(context.userId, args.workflowId);
      return { copyOf: args.workflowId, ...(await workflowView(context.userId, created.id)) };
    },
  }),
  defineTool({
    name: "move_workflow",
    title: "Move a workflow to another project",
    description:
      "Move a workflow and its runs to another project. The workflow is turned off, so turn it on again with set_workflow_active. Secrets, installed plugins and stored values stay in the old project: nodes that used a plugin or called another workflow there lose that choice, and needsPublish is then true, meaning the draft changed and must be set up and published again. Refused while the workflow has a run in progress.",
    scope: "chainos:write",
    input: z.object({
      workflowId,
      project: projectRef.describe("Project id or slug to move the workflow to."),
    }),
    annotations: additive,
    run: async (context, args) => {
      const target = await resolveProject(context.userId, args.project);
      const moved = await workflows.moveWorkflow(context.userId, args.workflowId, target.id);
      return { moved: true, workflowId: args.workflowId, isActive: false, ...moved };
    },
  }),
  defineTool({
    name: "set_error_workflow",
    title: "Set a workflow's error workflow",
    description:
      "Pick the workflow that runs when this one fails, or null to stop. The error workflow needs an Error Trigger and must be published. It does not run for runs started by hand.",
    scope: "chainos:write",
    input: z.object({ workflowId, errorWorkflowId: z.string().nullable() }),
    annotations: idempotent,
    run: (context, args) =>
      workflows.setErrorWorkflow(context.userId, args.workflowId, args.errorWorkflowId),
  }),
  defineTool({
    name: "publish_workflow",
    title: "Publish a workflow",
    description:
      "Publish the current draft as a new version. Webhooks, schedules, poll triggers and other workflows use the published version once the workflow is on. A changed schedule takes effect only after publishing. Set updateTemplate to push the published graph to this workflow's template; that needs the chainos:share permission. Templates never contain credentials. A template can only be made from a published workflow with no unpublished draft changes. Leaks that block must be fixed by moving values into secrets. Set acknowledgeWarnings only after the user has confirmed.",
    scope: "chainos:run",
    input: z.object({
      workflowId,
      updateTemplate: z
        .boolean()
        .optional()
        .describe(
          "Push the published graph to this workflow's template. Needs the chainos:share permission.",
        ),
      acknowledgeWarnings: z
        .boolean()
        .optional()
        .describe("Set only after the user has confirmed leak warnings."),
    }),
    annotations: idempotent,
    run: async (context, args) => {
      if (args.updateTemplate && !context.scopes.has("chainos:share")) {
        throw new Error(
          "Updating a template needs permission to share workflows as public templates (the chainos:share scope).",
        );
      }
      const published = await workflows.publishWorkflow(context.userId, args.workflowId, {
        updateTemplate: args.updateTemplate,
        acknowledgeWarnings: args.acknowledgeWarnings,
      });
      return {
        version: published.version,
        ...triggerUrls(published.triggers),
        liveSchedules: await liveSchedulesOf(args.workflowId),
        templateVersion: published.templateVersion,
        ...(published.templateError ? { templateError: published.templateError } : {}),
      };
    },
  }),
  defineTool({
    name: "set_workflow_active",
    title: "Turn a workflow on or off",
    description:
      "Turn a published workflow on, so its webhooks, schedules and poll triggers start runs, or off. A poll trigger records its starting point when it is turned on and starts runs only for items that arrive after that. The result lists the armed schedules with their next run time.",
    scope: "chainos:run",
    input: z.object({ workflowId, isActive: z.boolean() }),
    annotations: idempotent,
    run: async (context, args) => {
      const result = await workflows.setWorkflowActive(
        context.userId,
        args.workflowId,
        args.isActive,
      );
      return { ...result, liveSchedules: await liveSchedulesOf(args.workflowId) };
    },
  }),
  defineTool({
    name: "trash_workflow",
    title: "Move a workflow to the trash",
    description:
      "Move a workflow to the trash and turn it off. It can be restored with restore_workflow.",
    scope: "chainos:write",
    input: z.object({ workflowId }),
    annotations: destructive,
    run: async (context, args) => {
      await workflows.trashWorkflow(context.userId, args.workflowId);
      return { trashed: true, workflowId: args.workflowId };
    },
  }),
];

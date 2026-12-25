import { nodeKeyPattern } from "@repo/engine/graph";
import type { JsonValue } from "@repo/engine/graph";
import { isTriggerType, nodeOf, shownConfigOf } from "@repo/engine/registry";
import { nodePermissionsOf, permissionLabelOf } from "@repo/engine/setup";
import { DangerCircleIcon } from "@solar-icons/react/outline/danger-circle";
import { useState } from "react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { upstreamOf } from "~/lib/expressions/graph-scope";
import type { NodeSample } from "~/lib/expressions/samples";
import { lazyScope } from "~/lib/expressions/scope";

import { AvailableData } from "./available-data";
import { ConfigField, isFieldVisible } from "./config-fields";
import type { InstalledPluginOption } from "./config-fields";
import { FormUrls } from "./form-urls";
import type { FlowEdge, FlowNode } from "./graph-model";
import { nodeViewOf } from "./node-icons";
import { PollNote } from "./poll-note";
import { SchedulePreview } from "./schedule-preview";
import { WebhookUrls } from "./webhook-urls";

const errorModes = [
  { value: "stop", label: "Stop the run" },
  { value: "continue", label: "Continue" },
];

export type NodeSettingsActions = {
  onConfigChange: (nodeId: string, name: string, value: JsonValue) => void;
  onKeyChange: (nodeId: string, key: string) => void;
  onErrorModeChange: (nodeId: string, mode: "stop" | "continue") => void;
  onListen: (nodeId: string) => void;
  onCancelListen: () => void;
  onConnectPlugin: (nodeId: string, plugin: string, install: string, label: string) => void;
};

function keyIssueOf(key: string, node: FlowNode, nodes: FlowNode[]) {
  if (!nodeKeyPattern.test(key) || key.length > 64) {
    return "Use letters, numbers and underscores, starting with a letter.";
  }
  if (nodes.some((other) => other.id !== node.id && other.data.key === key)) {
    return "Another node already uses this key.";
  }
  return null;
}

function KeyField({
  id,
  node,
  nodes,
  disabled,
  onCommit,
}: {
  id: string;
  node: FlowNode;
  nodes: FlowNode[];
  disabled: boolean;
  onCommit: (key: string) => void;
}) {
  const [draft, setDraft] = useState(node.data.key);
  const issue = draft === node.data.key ? null : keyIssueOf(draft, node, nodes);

  function commit() {
    if (draft === node.data.key) return;
    if (issue) return;
    onCommit(draft);
  }

  return (
    <Field data-invalid={issue ? true : undefined}>
      <FieldLabel htmlFor={id}>Key</FieldLabel>
      <Input
        id={id}
        value={draft}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        aria-invalid={issue ? true : undefined}
        className="font-mono text-[12.5px]/5 md:text-[12.5px]/5"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
          if (event.key === "Escape") setDraft(node.data.key);
        }}
      />
      {issue ? (
        <FieldError>{issue}</FieldError>
      ) : (
        <FieldDescription>
          Other nodes read this node’s output as nodes.{node.data.key}
        </FieldDescription>
      )}
    </Field>
  );
}

function accessHelpOf(node: FlowNode) {
  const install = nodeOf(node.data.nodeType)?.install;
  if (!install) return undefined;
  const needed = nodePermissionsOf(install, {
    type: node.data.nodeType,
    config: node.data.config,
  });
  if (needed.length === 0) return undefined;
  return `This node needs ${needed.map(permissionLabelOf).join(", ")}.`;
}

function availablePathsOf(
  node: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  secretNames: string[],
) {
  const upstream = upstreamOf(node.id, edges);
  const agents = new Set(
    edges
      .filter((edge) => {
        const source = nodes.find((other) => other.id === edge.source);
        const handle = source ? nodeOf(source.data.nodeType)?.toolHandle : null;
        return edge.target === node.id && handle && edge.sourceHandle === handle;
      })
      .map((edge) => edge.source),
  );
  const before = nodes.filter((other) => upstream.has(other.id) && !agents.has(other.id));
  return [
    ...(agents.size > 0 ? ['fromAI("name", "description")'] : []),
    "trigger",
    ...before
      .filter((other) => !isTriggerType(other.data.nodeType))
      .map((other) => `nodes.${other.data.key}`),
    ...(before.some((other) => other.data.nodeType === "loop") ? ["loop.item", "loop.index"] : []),
    ...secretNames.map((name) => `secrets.${name}`),
    "run.resumeUrl",
    "run.resumeFormUrl",
    "today()",
    "daysAgo(1)",
  ];
}

export function NodeSettings({
  node,
  nodes,
  edges,
  readOnly,
  token,
  secretNames,
  workflows,
  installedPlugins,
  samples,
  listening,
  canListen,
  actions,
  idPrefix: idPrefixOverride,
  children,
}: {
  node: FlowNode;
  nodes: FlowNode[];
  edges: FlowEdge[];
  readOnly: boolean;
  token: string | undefined;
  secretNames: string[];
  workflows: { id: string; name: string }[];
  installedPlugins: InstalledPluginOption[];
  samples: Record<string, NodeSample>;
  listening: boolean;
  canListen: boolean;
  actions: NodeSettingsActions;
  idPrefix?: string;
  children?: ReactNode;
}) {
  const idPrefix = idPrefixOverride ?? node.id;
  const view = nodeViewOf(node.data.nodeType);
  const { definition } = view;
  const config = shownConfigOf(node.data.nodeType, node.data.config);
  const fields = (definition?.fields ?? []).filter((spec) => isFieldVisible(spec, config));
  const scope = view.isTrigger
    ? null
    : lazyScope({
        nodeId: node.id,
        nodes: nodes.map((item) => ({
          id: item.id,
          key: item.data.key,
          type: item.data.nodeType,
          config: item.data.config,
        })),
        edges,
        secretNames,
        samples,
      });

  return (
    <FieldGroup>
      <KeyField
        key={node.data.key}
        id={`${idPrefix}-key`}
        node={node}
        nodes={nodes}
        disabled={readOnly}
        onCommit={(key) => actions.onKeyChange(node.id, key)}
      />
      {definition ? null : (
        <Alert variant="destructive">
          <DangerCircleIcon />
          <AlertTitle>This node can’t run</AlertTitle>
          <AlertDescription>
            {node.data.nodeType} is not available in this app. Delete the node, or the run will fail
            when it reaches it.
          </AlertDescription>
        </Alert>
      )}
      {definition?.trigger?.kind === "webhook" ? (
        <WebhookUrls
          token={token}
          listening={listening}
          canListen={canListen}
          onListen={() => actions.onListen(node.id)}
          onCancelListen={actions.onCancelListen}
        />
      ) : null}
      {definition?.trigger?.kind === "form" ? (
        <FormUrls
          token={token}
          listening={listening}
          canListen={canListen}
          onListen={() => actions.onListen(node.id)}
          onCancelListen={actions.onCancelListen}
        />
      ) : null}
      {fields.map((spec) => (
        <ConfigField
          key={spec.name}
          spec={spec}
          nodeId={idPrefix}
          config={config}
          workflows={workflows}
          installedPlugins={installedPlugins}
          disabled={readOnly}
          scope={scope}
          help={spec.kind === "plugin" ? accessHelpOf(node) : undefined}
          onChange={(name, value) => actions.onConfigChange(node.id, name, value)}
          onConnectPlugin={(plugin, install, label) =>
            actions.onConnectPlugin(node.id, plugin, install, label)
          }
        />
      ))}
      {node.data.nodeType === "schedule_trigger" ? (
        <SchedulePreview config={node.data.config} />
      ) : null}
      {definition?.trigger?.kind === "poll" ? (
        <PollNote definition={definition} config={config} />
      ) : null}
      {view.isTrigger ? null : (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-on-error`}>On error</FieldLabel>
          <OptionSelect
            id={`${idPrefix}-on-error`}
            value={node.data.onError}
            options={errorModes}
            disabled={readOnly}
            onChange={(mode) =>
              actions.onErrorModeChange(node.id, mode === "continue" ? "continue" : "stop")
            }
          />
          <FieldDescription>
            Continue passes an error value on and keeps the run going.
          </FieldDescription>
        </Field>
      )}
      {view.isTrigger ? null : (
        <AvailableData
          paths={availablePathsOf(node, nodes, edges, secretNames)}
          wrap={node.data.nodeType !== "code"}
        />
      )}
      {children}
    </FieldGroup>
  );
}

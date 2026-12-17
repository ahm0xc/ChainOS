import { nodeKeyPattern } from "@repo/engine/graph";
import type { JsonValue } from "@repo/engine/graph";
import { isTriggerType } from "@repo/engine/registry";
import { CloseIcon } from "@solar-icons/react/outline/close";
import { DangerCircleIcon } from "@solar-icons/react/outline/danger-circle";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { useState } from "react";

import { NodeGlyph } from "~/components/app/plugin-logo";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Separator } from "~/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import type { NodeSample } from "~/lib/expressions/samples";
import { lazyScope } from "~/lib/expressions/scope";
import type { StepView } from "~/lib/runs/types";

import { AvailableData } from "./available-data";
import { ConfigField, OptionSelect, isFieldVisible } from "./config-fields";
import type { InstalledPluginOption } from "./config-fields";
import { FormUrls } from "./form-urls";
import { upstreamNodeIds } from "./graph-model";
import type { FlowEdge, FlowNode } from "./graph-model";
import { nodeViewOf } from "./node-icons";
import { SchedulePreview } from "./schedule-preview";
import { StepDetails } from "./step-details";
import { WebhookUrls } from "./webhook-urls";

const errorModes = [
  { value: "stop", label: "Stop the run" },
  { value: "continue", label: "Continue" },
];

export type NodePanelActions = {
  onConfigChange: (nodeId: string, name: string, value: JsonValue) => void;
  onKeyChange: (nodeId: string, key: string) => void;
  onErrorModeChange: (nodeId: string, mode: "stop" | "continue") => void;
  onDelete: (nodeId: string) => void;
  onClose: () => void;
  onListen: (nodeId: string) => void;
  onCancelListen: () => void;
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
  node,
  nodes,
  disabled,
  onCommit,
}: {
  node: FlowNode;
  nodes: FlowNode[];
  disabled: boolean;
  onCommit: (key: string) => void;
}) {
  const [draft, setDraft] = useState(node.data.key);
  const issue = draft === node.data.key ? null : keyIssueOf(draft, node, nodes);
  const id = `${node.id}-key`;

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

function availablePathsOf(
  node: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  secretNames: string[],
) {
  const upstream = upstreamNodeIds(node.id, edges);
  const before = nodes.filter((other) => upstream.has(other.id));
  return [
    "trigger",
    ...before
      .filter((other) => !isTriggerType(other.data.nodeType))
      .map((other) => `nodes.${other.data.key}`),
    ...(before.some((other) => other.data.nodeType === "loop") ? ["loop.item", "loop.index"] : []),
    ...secretNames.map((name) => `secrets.${name}`),
    "today()",
    "daysAgo(1)",
  ];
}

function OutputTab({ steps, running }: { steps: StepView[]; running: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  const step = steps.find((item) => item.id === picked) ?? steps.at(-1);

  if (!step) {
    return (
      <Empty className="p-6">
        <EmptyHeader>
          <EmptyTitle>{running ? "Running" : "Nothing to show yet"}</EmptyTitle>
          <EmptyDescription>
            {running
              ? "This node’s input and output appear as soon as it finishes."
              : "Run the workflow to see what this node receives and returns."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {steps.length > 1 ? (
        <OptionSelect
          value={step.id}
          options={steps.map((item, index) => ({
            value: item.id,
            label: `Time ${index + 1} of ${steps.length}`,
          }))}
          onChange={setPicked}
        />
      ) : null}
      <StepDetails step={step} />
    </div>
  );
}

export function NodePanel({
  node,
  nodes,
  edges,
  readOnly,
  token,
  secretNames,
  workflows,
  installedPlugins,
  steps,
  samples,
  running,
  listening,
  canListen,
  actions,
}: {
  node: FlowNode;
  nodes: FlowNode[];
  edges: FlowEdge[];
  readOnly: boolean;
  token: string | undefined;
  secretNames: string[];
  workflows: { id: string; name: string }[];
  installedPlugins: InstalledPluginOption[];
  steps: StepView[];
  samples: Record<string, NodeSample>;
  running: boolean;
  listening: boolean;
  canListen: boolean;
  actions: NodePanelActions;
}) {
  const view = nodeViewOf(node.data.nodeType);
  const { definition } = view;
  const fields = (definition?.fields ?? []).filter((spec) =>
    isFieldVisible(spec, node.data.config),
  );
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
    <aside
      aria-label={`${view.label} settings`}
      className="bg-surface-main flex h-full min-w-0 flex-col"
    >
      <header className="flex shrink-0 items-center gap-2.5 px-4 pt-3.5 pb-3">
        <span className="border-edge-tile bg-surface-tile text-fg-secondary shadow-tile flex size-8 shrink-0 items-center justify-center rounded-[8px] border-[0.5px]">
          <NodeGlyph definition={definition} className="size-[18px]" />
        </span>
        <div className="flex min-w-0 grow flex-col">
          <h2 className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            {view.label}
          </h2>
          <p className="text-fg-tertiary truncate text-[12.5px]/[18px] tracking-[-0.005em]">
            {view.description}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close the panel"
          onClick={actions.onClose}
        >
          <CloseIcon />
        </Button>
      </header>
      <Tabs defaultValue="config" className="min-h-0 grow gap-0">
        <div className="shrink-0 px-4 pb-3">
          <TabsList aria-label="Node panel">
            <TabsTrigger value="config">Config</TabsTrigger>
            <TabsTrigger value="output">Output</TabsTrigger>
          </TabsList>
        </div>
        <Separator />
        <TabsContent value="config" className="min-h-0 overflow-y-auto p-4">
          <FieldGroup>
            <KeyField
              key={node.data.key}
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
                  {node.data.nodeType} is not available in this app. Delete the node, or the run
                  will fail when it reaches it.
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
                nodeId={node.id}
                config={node.data.config}
                workflows={workflows}
                installedPlugins={installedPlugins}
                disabled={readOnly}
                scope={scope}
                onChange={(name, value) => actions.onConfigChange(node.id, name, value)}
              />
            ))}
            {node.data.nodeType === "schedule_trigger" ? (
              <SchedulePreview config={node.data.config} />
            ) : null}
            {view.isTrigger ? null : (
              <Field>
                <FieldLabel htmlFor={`${node.id}-on-error`}>On error</FieldLabel>
                <OptionSelect
                  id={`${node.id}-on-error`}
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
            {readOnly ? null : (
              <Button
                variant="secondary"
                className="self-start"
                onClick={() => actions.onDelete(node.id)}
              >
                <TrashBinTrashIcon data-icon="inline-start" />
                Delete node
              </Button>
            )}
          </FieldGroup>
        </TabsContent>
        <TabsContent value="output" className="min-h-0 overflow-y-auto p-4">
          <OutputTab steps={steps} running={running} />
        </TabsContent>
      </Tabs>
    </aside>
  );
}

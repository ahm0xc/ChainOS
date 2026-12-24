import { BugIcon } from "@solar-icons/react/outline/bug";
import { CloseIcon } from "@solar-icons/react/outline/close";
import { TrashBinTrashIcon } from "@solar-icons/react/outline/trash-bin-trash";
import { useState } from "react";

import { NodeGlyph } from "~/components/app/plugin-logo";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { OptionSelect } from "~/components/ui/option-select";
import { Separator } from "~/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import type { NodeSample } from "~/lib/expressions/samples";
import type { StepView } from "~/lib/runs/types";

import type { InstalledPluginOption } from "./config-fields";
import type { FlowEdge, FlowNode } from "./graph-model";
import { isTestable, nodeViewOf } from "./node-icons";
import { NodeSettings } from "./node-settings";
import type { NodeSettingsActions } from "./node-settings";
import { StepDetails } from "./step-details";

export type NodePanelActions = NodeSettingsActions & {
  onDelete: (nodeId: string) => void;
  onClose: () => void;
  onTest: (nodeId: string) => void;
};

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
        <div className="flex shrink-0 items-center justify-between gap-2 px-4 pb-3">
          <TabsList aria-label="Node panel">
            <TabsTrigger value="config">Config</TabsTrigger>
            <TabsTrigger value="output">Output</TabsTrigger>
          </TabsList>
          {readOnly || !isTestable(view) ? null : (
            <Button variant="secondary" onClick={() => actions.onTest(node.id)}>
              <BugIcon data-icon="inline-start" />
              Test node
            </Button>
          )}
        </div>
        <Separator />
        <TabsContent value="config" className="min-h-0 overflow-y-auto p-4">
          <NodeSettings
            node={node}
            nodes={nodes}
            edges={edges}
            readOnly={readOnly}
            token={token}
            secretNames={secretNames}
            workflows={workflows}
            installedPlugins={installedPlugins}
            samples={samples}
            listening={listening}
            canListen={canListen}
            actions={actions}
          >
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
          </NodeSettings>
        </TabsContent>
        <TabsContent value="output" className="min-h-0 overflow-y-auto p-4">
          <OutputTab steps={steps} running={running} />
        </TabsContent>
      </Tabs>
    </aside>
  );
}

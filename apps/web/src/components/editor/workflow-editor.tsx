import { ClockIcon, CursorClickIcon, PlusIcon, WebhooksLogoIcon } from "@phosphor-icons/react";
import { defaultHandle } from "@repo/engine/graph";
import type { JsonValue, NodeType } from "@repo/engine/graph";
import { isTriggerType, nodeOf } from "@repo/engine/registry";
import {
  Panel,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import type { Connection } from "@xyflow/react";
import { useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "~/components/ui/resizable";
import { toast } from "~/components/ui/toast";
import { useAutosave } from "~/hooks/use-autosave";
import { useRunStream } from "~/hooks/use-run-stream";
import { listenForTestWebhook, startRun, stopRun } from "~/lib/runs/functions";
import { isFinished } from "~/lib/runs/types";
import type { getWorkflow } from "~/lib/workflows/functions";
import { publishWorkflow, renameWorkflow, setWorkflowActive } from "~/lib/workflows/functions";

import { AddNodeMenu } from "./add-node-menu";
import type { AddNodeSource } from "./canvas-context";
import { EditorTopBar } from "./editor-top-bar";
import type { TriggerOption } from "./editor-top-bar";
import {
  createFlowNode,
  edgeIdOf,
  isConnectionAllowed,
  renameNodeKey,
  toFlowEdges,
  toFlowNodes,
  toGraph,
  triggerNodesOf,
} from "./graph-model";
import type { FlowEdge, FlowNode } from "./graph-model";
import { NodePanel } from "./node-panel";
import type { NodePanelActions } from "./node-panel";
import { nodeStatusesOf, stepsOfNode } from "./run-state";
import { tidyLayout } from "./tidy-layout";
import { WorkflowCanvas } from "./workflow-canvas";

export type EditorWorkflow = Awaited<ReturnType<typeof getWorkflow>>;

const columnGap = 300;
const rowGap = 120;
const newNodeWidth = 224;
const newNodeHeight = 56;
const nodePadding = 24;

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function report(title: string, error: unknown) {
  toast.add({ type: "error", title, description: messageOf(error) });
}

function EmptyCanvas({ onPick }: { onPick: (type: NodeType) => void }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
      <Empty className="bg-surface-card shadow-card pointer-events-auto max-w-md flex-none border-[0.5px] border-solid">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CursorClickIcon weight="fill" />
          </EmptyMedia>
          <EmptyTitle>Choose a trigger</EmptyTitle>
          <EmptyDescription>
            Every workflow starts with a trigger. Run it by hand, let an HTTP request start it, or
            run it on a schedule.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button variant="secondary" onClick={() => onPick("manual_trigger")}>
              <CursorClickIcon weight="fill" data-icon="inline-start" />
              Manual Trigger
            </Button>
            <Button variant="secondary" onClick={() => onPick("webhook_trigger")}>
              <WebhooksLogoIcon weight="fill" data-icon="inline-start" />
              Webhook Trigger
            </Button>
            <Button variant="secondary" onClick={() => onPick("schedule_trigger")}>
              <ClockIcon weight="fill" data-icon="inline-start" />
              Schedule Trigger
            </Button>
          </div>
        </EmptyContent>
      </Empty>
    </div>
  );
}

function Editor({ workflow }: { workflow: EditorWorkflow }) {
  const flow = useReactFlow<FlowNode, FlowEdge>();
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(
    toFlowNodes(workflow.draftGraph),
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>(
    toFlowEdges(workflow.draftGraph),
  );
  const [name, setName] = useState(workflow.name);
  const [isActive, setIsActive] = useState(workflow.isActive);
  const [published, setPublished] = useState(workflow.published);
  const [savedDraftHash, setSavedDraftHash] = useState(workflow.draftHash);
  const [triggers, setTriggers] = useState(workflow.triggers);
  const [runId, setRunId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [listeningNodeId, setListeningNodeId] = useState<string | null>(null);
  const listenAttempt = useRef(0);
  const canvasRef = useRef<HTMLDivElement>(null);

  const graphJson = JSON.stringify(toGraph(nodes, edges));
  const [initialJson] = useState(graphJson);
  const autosave = useAutosave({
    workflowId: workflow.id,
    revision: workflow.draftRevision,
    savedJson: initialJson,
    onSaved: (saved) => {
      setSavedDraftHash(saved.draftHash);
      setTriggers(saved.triggers);
    },
  });
  const notify = autosave.notify;

  useEffect(() => {
    notify(graphJson);
  }, [graphJson, notify]);

  const stream = useRunStream(runId);
  const statuses = nodeStatusesOf(stream.steps, stream.runningNodeIds);
  const runInProgress = runId !== null && (stream.run === null || !isFinished(stream.run.status));
  const selected = nodes.filter((node) => node.selected);
  const selectedNode = selected.length === 1 ? selected[0] : undefined;
  const hasManualTrigger = nodes.some((node) => node.data.nodeType === "manual_trigger");
  const triggerOptions: TriggerOption[] = triggerNodesOf(nodes).flatMap((node) =>
    isTriggerType(node.data.nodeType)
      ? [
          {
            nodeId: node.id,
            key: node.data.key,
            type: node.data.nodeType,
            isWebhook: nodeOf(node.data.nodeType)?.trigger?.kind === "webhook",
          },
        ]
      : [],
  );
  const locked = autosave.status === "conflict";
  const hasUnpublishedChanges =
    published === null || published.hash !== savedDraftHash || autosave.status !== "saved";

  function freeSpotInView(current: FlowNode[]) {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return { x: 0, y: 0 };
    const center = flow.screenToFlowPosition({
      x: bounds.left + bounds.width / 2,
      y: bounds.top + bounds.height / 2,
    });
    const origin = { x: center.x - newNodeWidth / 2, y: center.y - newNodeHeight / 2 };
    const isFree = (x: number, y: number) =>
      current.every((node) => {
        const width = node.measured?.width ?? newNodeWidth;
        const height = node.measured?.height ?? newNodeHeight;
        return (
          x + newNodeWidth + nodePadding <= node.position.x ||
          node.position.x + width + nodePadding <= x ||
          y + newNodeHeight + nodePadding <= node.position.y ||
          node.position.y + height + nodePadding <= y
        );
      });
    const stepX = newNodeWidth + nodePadding;
    const stepY = newNodeHeight + nodePadding;
    for (let ring = 0; ring < 40; ring++) {
      let best: { x: number; y: number } | undefined;
      let bestDistance = Infinity;
      for (let column = -ring; column <= ring; column++) {
        for (let row = -ring; row <= ring; row++) {
          if (Math.max(Math.abs(column), Math.abs(row)) !== ring) continue;
          const x = origin.x + column * stepX;
          const y = origin.y + row * stepY;
          const distance = Math.hypot(column * stepX, row * stepY);
          if (distance < bestDistance && isFree(x, y)) {
            best = { x, y };
            bestDistance = distance;
          }
        }
      }
      if (best) return { x: Math.round(best.x), y: Math.round(best.y) };
    }
    return { x: Math.round(origin.x), y: Math.round(origin.y) };
  }

  function positionFor(from: AddNodeSource | undefined) {
    const current = flow.getNodes();
    const source = from ? current.find((node) => node.id === from.nodeId) : undefined;
    if (source) {
      const siblings = flow.getEdges().filter((edge) => edge.source === source.id).length;
      return {
        x: source.position.x + columnGap,
        y: source.position.y + siblings * rowGap,
      };
    }
    return freeSpotInView(current);
  }

  function addNode(type: NodeType, from?: AddNodeSource) {
    if (locked) return;
    const current = flow.getNodes();
    if (type === "manual_trigger" && current.some((node) => node.data.nodeType === type)) {
      toast.add({
        title: "One Manual Trigger is enough",
        description: "A workflow can have only one Manual Trigger.",
      });
      return;
    }
    const node = createFlowNode(type, positionFor(from), current);
    setNodes((existing) => [
      ...existing.map((item) => (item.selected ? { ...item, selected: false } : item)),
      node,
    ]);
    if (from) {
      setEdges((existing) => [
        ...existing,
        {
          id: edgeIdOf(from.nodeId, from.handleId, node.id),
          source: from.nodeId,
          sourceHandle: from.handleId,
          target: node.id,
        },
      ]);
    }
  }

  function tidy() {
    if (locked) return;
    const layout = tidyLayout(flow.getNodes(), flow.getEdges());
    setNodes((existing) =>
      existing.map((node) => {
        const position = layout.get(node.id);
        return position ? { ...node, position } : node;
      }),
    );
  }

  function connect(connection: Connection) {
    if (!isConnectionAllowed(connection, flow.getNodes(), flow.getEdges())) return;
    const sourceHandle = connection.sourceHandle ?? defaultHandle;
    setEdges((existing) => [
      ...existing,
      {
        id: edgeIdOf(connection.source, sourceHandle, connection.target),
        source: connection.source,
        sourceHandle,
        target: connection.target,
      },
    ]);
  }

  function patchNode(nodeId: string, patch: Partial<FlowNode["data"]>) {
    setNodes((existing) =>
      existing.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, ...patch } } : node,
      ),
    );
  }

  function changeConfig(nodeId: string, field: string, value: JsonValue) {
    setNodes((existing) =>
      existing.map((node) =>
        node.id === nodeId
          ? {
              ...node,
              data: { ...node.data, config: { ...node.data.config, [field]: value } },
            }
          : node,
      ),
    );
  }

  async function run(triggerNodeId: string) {
    setStarting(true);
    try {
      if (!(await autosave.flush())) return;
      const started = await startRun({
        data: { workflowId: workflow.id, triggerNodeId, mode: "draft" },
      });
      setRunId(started.runId);
    } catch (error) {
      report("Couldn’t start the run", error);
    } finally {
      setStarting(false);
    }
  }

  async function listen(nodeId: string) {
    const attempt = ++listenAttempt.current;
    setListeningNodeId(nodeId);
    try {
      if (!(await autosave.flush())) return;
      const result = await listenForTestWebhook({
        data: { workflowId: workflow.id, nodeId },
      });
      if (attempt !== listenAttempt.current) return;
      if (result.runId) {
        setRunId(result.runId);
      } else {
        toast.add({
          title: "No request arrived",
          description: "Listening stopped after two minutes. Start it again when you are ready.",
        });
      }
    } catch (error) {
      if (attempt === listenAttempt.current) report("Couldn’t listen for a request", error);
    } finally {
      if (attempt === listenAttempt.current) setListeningNodeId(null);
    }
  }

  function cancelListen() {
    listenAttempt.current++;
    setListeningNodeId(null);
  }

  async function stop() {
    if (!runId) return;
    try {
      await stopRun({ data: { runId } });
    } catch (error) {
      report("Couldn’t stop the run", error);
    }
  }

  async function publish() {
    setPublishing(true);
    try {
      if (!(await autosave.flush())) return;
      const result = await publishWorkflow({ data: { workflowId: workflow.id } });
      setPublished({
        snapshotId: result.snapshotId,
        version: result.version,
        hash: result.hash,
      });
      setTriggers(result.triggers);
      toast.add({
        type: "success",
        title: `Published version ${result.version}`,
        description: isActive
          ? "Webhooks now run this version."
          : "Turn the workflow on to accept webhook requests.",
      });
    } catch (error) {
      report("Couldn’t publish", error);
    } finally {
      setPublishing(false);
    }
  }

  async function rename(next: string) {
    const previous = name;
    setName(next);
    try {
      await renameWorkflow({ data: { workflowId: workflow.id, name: next } });
    } catch (error) {
      setName(previous);
      report("Couldn’t rename the workflow", error);
    }
  }

  async function changeActive(next: boolean) {
    setIsActive(next);
    try {
      await setWorkflowActive({ data: { workflowId: workflow.id, isActive: next } });
    } catch (error) {
      setIsActive(!next);
      report(next ? "Couldn’t turn the workflow on" : "Couldn’t turn the workflow off", error);
    }
  }

  const panelActions: NodePanelActions = {
    onConfigChange: changeConfig,
    onKeyChange: (nodeId, key) => setNodes((existing) => renameNodeKey(existing, nodeId, key)),
    onErrorModeChange: (nodeId, onError) => patchNode(nodeId, { onError }),
    onDelete: (nodeId) => void flow.deleteElements({ nodes: [{ id: nodeId }] }),
    onClose: () =>
      setNodes((existing) =>
        existing.map((node) => (node.selected ? { ...node, selected: false } : node)),
      ),
    onListen: (nodeId) => void listen(nodeId),
    onCancelListen: cancelListen,
  };

  return (
    <div className="bg-surface-main text-fg-secondary flex h-svh flex-col">
      <EditorTopBar
        workflowId={workflow.id}
        projectSlug={workflow.project.slug}
        projectName={workflow.project.name}
        name={name}
        saveStatus={autosave.status}
        published={published}
        isActive={isActive}
        triggers={triggerOptions}
        run={stream.run}
        runId={runId}
        starting={starting}
        listening={listeningNodeId !== null}
        publishing={publishing}
        canPublish={hasUnpublishedChanges}
        onRename={(next) => void rename(next)}
        onActiveChange={(next) => void changeActive(next)}
        onRun={(nodeId) => void run(nodeId)}
        onListen={(nodeId) => void listen(nodeId)}
        onCancelListen={cancelListen}
        onStop={() => void stop()}
        onPublish={() => void publish()}
      />
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel id="canvas" minSize={320}>
          <div ref={canvasRef} className="relative size-full">
            <WorkflowCanvas
              nodes={nodes}
              edges={edges}
              context={{
                readOnly: locked,
                dimIdle: false,
                statuses,
                hasManualTrigger,
                installedPlugins: workflow.installedPlugins,
                onAddNode: addNode,
              }}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={connect}
              onTidy={tidy}
              isValidConnection={(connection) =>
                isConnectionAllowed(connection, flow.getNodes(), flow.getEdges())
              }
            >
              {nodes.length > 0 && !locked ? (
                <Panel position="top-left">
                  <AddNodeMenu
                    includeTriggers
                    hasManualTrigger={hasManualTrigger}
                    installedPlugins={workflow.installedPlugins}
                    onPick={(type) => addNode(type)}
                    trigger={
                      <Button variant="secondary">
                        <PlusIcon data-icon="inline-start" />
                        Add node
                      </Button>
                    }
                  />
                </Panel>
              ) : null}
            </WorkflowCanvas>
            {nodes.length === 0 ? <EmptyCanvas onPick={(type) => addNode(type)} /> : null}
          </div>
        </ResizablePanel>
        {selectedNode ? (
          <>
            <ResizableHandle />
            <ResizablePanel
              id="node-panel"
              defaultSize={400}
              minSize={340}
              maxSize={720}
              groupResizeBehavior="preserve-pixel-size"
            >
              <NodePanel
                key={selectedNode.id}
                node={selectedNode}
                nodes={nodes}
                edges={edges}
                readOnly={locked}
                token={triggers.find((trigger) => trigger.nodeId === selectedNode.id)?.token}
                secretNames={workflow.secretNames}
                workflows={workflow.workflows}
                installedPlugins={workflow.installedPlugins}
                steps={stepsOfNode(stream.steps, selectedNode.id)}
                running={runInProgress}
                listening={listeningNodeId === selectedNode.id}
                canListen={listeningNodeId === null && !runInProgress && !starting}
                actions={panelActions}
              />
            </ResizablePanel>
          </>
        ) : null}
      </ResizablePanelGroup>
    </div>
  );
}

export function WorkflowEditor({ workflow }: { workflow: EditorWorkflow }) {
  return (
    <ReactFlowProvider>
      <Editor workflow={workflow} />
    </ReactFlowProvider>
  );
}

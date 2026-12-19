import { defaultHandle } from "@repo/engine/graph";
import type { JsonValue, NodeType, WorkflowGraph } from "@repo/engine/graph";
import { installedPluginField, isTriggerType, nodeOf } from "@repo/engine/registry";
import { AddIcon } from "@solar-icons/react/outline/add";
import { useNavigate } from "@tanstack/react-router";
import {
  Panel,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import type { Connection } from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "~/components/ui/resizable";
import { toast } from "~/components/ui/toast";
import { useAutosave } from "~/hooks/use-autosave";
import { useRunStream } from "~/hooks/use-run-stream";
import { useWorkflowHistory } from "~/hooks/use-workflow-history";
import { samplesOf } from "~/lib/expressions/samples";
import type { NodeSample } from "~/lib/expressions/samples";
import { getNodeSamples, listenForTestWebhook, startRun, stopRun } from "~/lib/runs/functions";
import { isFinished } from "~/lib/runs/types";
import { templateStateOf, updateTemplateVersion } from "~/lib/templates/functions";
import {
  getWorkflow,
  publishWorkflow,
  renameWorkflow,
  setWorkflowActive,
} from "~/lib/workflows/functions";

import { AddNodePanel } from "./add-node-panel";
import type { AddNodeSource } from "./canvas-context";
import { ConnectPluginDialog } from "./connect-plugin-dialog";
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
import type { NodeSettingsActions } from "./node-settings";
import { NodeTestDialog } from "./node-test-dialog";
import { nodeStatusesOf, stepsOfNode } from "./run-state";
import { TemplateUpdateWarningDialog } from "./share-template";
import type { TemplateState } from "./share-template";
import { tidyLayout } from "./tidy-layout";
import { TriggerPanel, TriggerPlaceholder } from "./trigger-picker";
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

type ConnectPluginTarget = {
  plugin: string;
  install: string;
};

function assignBlankPlugins(nodes: FlowNode[], plugin: string, install: string, installId: string) {
  return nodes.map((node) => {
    const definition = nodeOf(node.data.nodeType);
    if (!definition?.install) return node;
    if (definition.plugin.id !== plugin || definition.install.name !== install) return node;
    const current = node.data.config[installedPluginField];
    if (typeof current === "string" && current) return node;
    return {
      ...node,
      data: {
        ...node.data,
        config: { ...node.data.config, [installedPluginField]: installId },
      },
    };
  });
}

function Editor({
  workflow,
  connectedInstall,
  oauthError,
}: {
  workflow: EditorWorkflow;
  connectedInstall?: string;
  oauthError?: string;
}) {
  const flow = useReactFlow<FlowNode, FlowEdge>();
  const navigate = useNavigate();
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
  const [picker, setPicker] = useState<{
    kind: "node" | "trigger";
    from?: AddNodeSource;
  } | null>(null);
  const [testNodeId, setTestNodeId] = useState<string | null>(null);
  const [savedSamples, setSavedSamples] = useState<Record<string, NodeSample>>({});
  const [installedPlugins, setInstalledPlugins] = useState(workflow.installedPlugins);
  const [templateState, setTemplateState] = useState<TemplateState | null>(null);
  const [connectTarget, setConnectTarget] = useState<ConnectPluginTarget | null>(null);
  const [templateWarning, setTemplateWarning] = useState<string | null>(null);
  const [updatingTemplate, setUpdatingTemplate] = useState(false);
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
      void refreshTemplateState();
    },
  });
  const notify = autosave.notify;

  useEffect(() => {
    notify(graphJson);
  }, [graphJson, notify]);

  const workflowId = workflow.id;

  async function refreshTemplateState() {
    try {
      setTemplateState(await templateStateOf({ data: { workflowId } }));
    } catch (error) {
      report("Couldn’t load the template", error);
    }
  }

  async function refreshInstalledPlugins() {
    const next = await getWorkflow({ data: { workflowId } });
    setInstalledPlugins(next.installedPlugins);
    return next.installedPlugins;
  }

  async function applyInstalledPlugin(installId: string) {
    try {
      const plugins = await refreshInstalledPlugins();
      const added = plugins.find((item) => item.id === installId);
      if (!added) return false;
      setNodes((existing) => assignBlankPlugins(existing, added.plugin, added.type, added.id));
      return true;
    } catch (error) {
      report("Couldn’t refresh plugins", error);
      return false;
    }
  }

  useEffect(() => {
    let ignored = false;
    getNodeSamples({ data: { workflowId } })
      .then((found) => {
        if (!ignored) setSavedSamples(found);
      })
      .catch(() => {});
    return () => {
      ignored = true;
    };
  }, [workflowId]);

  useEffect(() => {
    void refreshTemplateState();
  }, [workflowId]);

  useEffect(() => {
    if (!connectedInstall && !oauthError) return;
    if (oauthError) report("Couldn’t connect the plugin", new Error(oauthError));
    const done = connectedInstall ? applyInstalledPlugin(connectedInstall) : Promise.resolve(false);
    void done.finally(() => {
      void navigate({ to: ".", search: {}, replace: true });
    });
  }, [connectedInstall, oauthError, workflowId]);

  const stream = useRunStream(runId);
  const samples = useMemo(
    () => ({ ...savedSamples, ...samplesOf(stream.steps) }),
    [savedSamples, stream.steps],
  );
  const statuses = nodeStatusesOf(stream.steps, stream.runningNodeIds);
  const runInProgress = runId !== null && (stream.run === null || !isFinished(stream.run.status));
  const selected = nodes.filter((node) => node.selected);
  const selectedNode = selected.length === 1 ? selected[0] : undefined;
  const selectedNodeId = selectedNode?.id;
  const testedNode = testNodeId ? nodes.find((node) => node.id === testNodeId) : undefined;
  const hasManualTrigger = nodes.some((node) => node.data.nodeType === "manual_trigger");
  const triggerOptions: TriggerOption[] = triggerNodesOf(nodes).flatMap((node) =>
    isTriggerType(node.data.nodeType)
      ? [
          {
            nodeId: node.id,
            key: node.data.key,
            type: node.data.nodeType,
            isTestable:
              nodeOf(node.data.nodeType)?.trigger?.kind === "webhook" ||
              nodeOf(node.data.nodeType)?.trigger?.kind === "form",
          },
        ]
      : [],
  );
  const locked = autosave.status === "conflict";

  function restoreGraph(json: string) {
    const graph = JSON.parse(json) as WorkflowGraph;
    setNodes((existing) => {
      const current = new Map(existing.map((node) => [node.id, node]));
      return toFlowNodes(graph).map((node) => {
        const kept = current.get(node.id);
        return kept ? { ...node, selected: kept.selected, measured: kept.measured } : node;
      });
    });
    setEdges((existing) => {
      const current = new Map(existing.map((edge) => [edge.id, edge]));
      return toFlowEdges(graph).map((edge) => ({
        ...edge,
        selected: current.get(edge.id)?.selected,
      }));
    });
  }

  useWorkflowHistory({
    graphJson,
    dragging: nodes.some((node) => node.dragging),
    disabled: locked,
    onRestore: restoreGraph,
  });

  useEffect(() => {
    if (selectedNodeId) setPicker(null);
  }, [selectedNodeId]);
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
    setPicker(null);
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

  async function publish(updateTemplate = false, acknowledgeWarnings = false) {
    setPublishing(true);
    try {
      if (!(await autosave.flush())) return;
      const result = await publishWorkflow({
        data: {
          workflowId: workflow.id,
          ...(updateTemplate ? { updateTemplate: true } : {}),
          ...(acknowledgeWarnings ? { acknowledgeWarnings: true } : {}),
        },
      });
      setPublished({
        snapshotId: result.snapshotId,
        version: result.version,
        hash: result.hash,
      });
      setTriggers(result.triggers);
      await refreshTemplateState();
      if (result.templateError) {
        setTemplateWarning(result.templateError);
        toast.add({
          type: "warning",
          title: `Published version ${result.version}`,
          description: "The workflow was published, but the template was not updated.",
        });
        return;
      }
      toast.add({
        type: "success",
        title: `Published version ${result.version}`,
        description: updateTemplate
          ? result.templateVersion
            ? `The template is now version ${result.templateVersion}.`
            : isActive
              ? "Webhooks now run this version."
              : "Turn the workflow on to accept webhook requests."
          : isActive
            ? "Webhooks now run this version."
            : "Turn the workflow on to accept webhook requests.",
      });
    } catch (error) {
      report("Couldn’t publish", error);
    } finally {
      setPublishing(false);
    }
  }

  async function retryTemplateUpdate() {
    const templateId = templateState?.template?.id;
    if (!templateId) return;
    setUpdatingTemplate(true);
    try {
      const result = await updateTemplateVersion({
        data: { templateId, acknowledgeWarnings: true },
      });
      setTemplateWarning(null);
      await refreshTemplateState();
      toast.add({
        type: "success",
        title: `Updated the template to version ${result.version}`,
      });
    } catch (error) {
      report("Couldn’t update the template", error);
    } finally {
      setUpdatingTemplate(false);
    }
  }

  function startConnectPlugin(_nodeId: string, plugin: string, install: string, _label: string) {
    setConnectTarget({ plugin, install });
  }

  function closeConnectPlugin(open: boolean) {
    if (!open) setConnectTarget(null);
  }

  async function assignConnectedPlugin(installed: { id: string; plugin: string; type: string }) {
    setConnectTarget(null);
    await refreshInstalledPlugins();
    setNodes((existing) =>
      assignBlankPlugins(existing, installed.plugin, installed.type, installed.id),
    );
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

  const settingsActions: NodeSettingsActions = {
    onConfigChange: changeConfig,
    onKeyChange: (nodeId, key) => setNodes((existing) => renameNodeKey(existing, nodeId, key)),
    onErrorModeChange: (nodeId, onError) => patchNode(nodeId, { onError }),
    onListen: (nodeId) => void listen(nodeId),
    onCancelListen: cancelListen,
    onConnectPlugin: startConnectPlugin,
  };

  const panelActions: NodePanelActions = {
    ...settingsActions,
    onDelete: (nodeId) => void flow.deleteElements({ nodes: [{ id: nodeId }] }),
    onClose: () =>
      setNodes((existing) =>
        existing.map((node) => (node.selected ? { ...node, selected: false } : node)),
      ),
    onTest: setTestNodeId,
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
        templateState={templateState}
        onRename={(next) => void rename(next)}
        onActiveChange={(next) => void changeActive(next)}
        onRun={(nodeId) => void run(nodeId)}
        onListen={(nodeId) => void listen(nodeId)}
        onCancelListen={cancelListen}
        onStop={() => void stop()}
        onPublish={() => void publish()}
        onPublishAndUpdateTemplate={() => void publish(true)}
        onRefreshTemplate={refreshTemplateState}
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
                onPickNode: (from) => setPicker({ kind: "node", from }),
              }}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={connect}
              onTidy={tidy}
              deletable={testedNode === undefined}
              isValidConnection={(connection) =>
                isConnectionAllowed(connection, flow.getNodes(), flow.getEdges())
              }
            >
              {nodes.length > 0 && !locked ? (
                <Panel position="top-left">
                  <Button variant="secondary" onClick={() => setPicker({ kind: "node" })}>
                    <AddIcon data-icon="inline-start" />
                    Add node
                  </Button>
                </Panel>
              ) : null}
            </WorkflowCanvas>
            {nodes.length === 0 ? (
              <TriggerPlaceholder disabled={locked} onOpen={() => setPicker({ kind: "trigger" })} />
            ) : null}
          </div>
        </ResizablePanel>
        {picker && !locked ? (
          <>
            <ResizableHandle />
            <ResizablePanel
              id="add-node-panel"
              defaultSize={320}
              minSize={280}
              maxSize={480}
              groupResizeBehavior="preserve-pixel-size"
            >
              {picker.kind === "trigger" ? (
                <TriggerPanel
                  projectSlug={workflow.project.slug}
                  installedPlugins={installedPlugins}
                  hasManualTrigger={hasManualTrigger}
                  onPick={(type) => addNode(type)}
                  onBack={nodes.length > 0 ? () => setPicker({ kind: "node" }) : undefined}
                  onClose={() => setPicker(null)}
                />
              ) : (
                <AddNodePanel
                  key={picker.from ? `${picker.from.nodeId}:${picker.from.handleId}` : "canvas"}
                  installedPlugins={installedPlugins}
                  onPick={(type) => addNode(type, picker.from)}
                  onAddTrigger={picker.from ? undefined : () => setPicker({ kind: "trigger" })}
                  onClose={() => setPicker(null)}
                />
              )}
            </ResizablePanel>
          </>
        ) : selectedNode ? (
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
                installedPlugins={installedPlugins}
                steps={stepsOfNode(stream.steps, selectedNode.id)}
                samples={samples}
                running={runInProgress}
                listening={listeningNodeId === selectedNode.id}
                canListen={listeningNodeId === null && !runInProgress && !starting}
                actions={panelActions}
              />
            </ResizablePanel>
          </>
        ) : null}
      </ResizablePanelGroup>
      {testedNode ? (
        <NodeTestDialog
          key={testedNode.id}
          workflowId={workflow.id}
          node={testedNode}
          nodes={nodes}
          edges={edges}
          readOnly={locked}
          secretNames={workflow.secretNames}
          workflows={workflow.workflows}
          installedPlugins={installedPlugins}
          samples={samples}
          actions={settingsActions}
          onSave={autosave.flush}
          onClose={() => setTestNodeId(null)}
        />
      ) : null}
      {connectTarget ? (
        <ConnectPluginDialog
          projectId={workflow.project.id}
          pluginId={connectTarget.plugin}
          installType={connectTarget.install}
          returnTo={`/p/${workflow.project.slug}/${workflow.id}`}
          open
          onOpenChange={closeConnectPlugin}
          onInstalled={(installed) => void assignConnectedPlugin(installed)}
        />
      ) : null}
      <TemplateUpdateWarningDialog
        open={templateWarning !== null}
        reason={templateWarning ?? ""}
        pending={updatingTemplate}
        onOpenChange={(open) => {
          if (!open) setTemplateWarning(null);
        }}
        onAcknowledge={() => void retryTemplateUpdate()}
      />
    </div>
  );
}

export function WorkflowEditor({
  workflow,
  connectedInstall,
  oauthError,
}: {
  workflow: EditorWorkflow;
  connectedInstall?: string;
  oauthError?: string;
}) {
  return (
    <ReactFlowProvider>
      <Editor workflow={workflow} connectedInstall={connectedInstall} oauthError={oauthError} />
    </ReactFlowProvider>
  );
}

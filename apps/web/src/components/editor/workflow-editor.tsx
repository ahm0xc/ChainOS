import { annotationSizeMax, annotationsMax, errorHandle } from "@repo/engine/graph";
import type { JsonValue, NodeType, WorkflowGraph } from "@repo/engine/graph";
import { isTriggerType, nodeOf } from "@repo/engine/registry";
import { ChecklistIcon } from "@solar-icons/react/bold/checklist";
import { AddIcon } from "@solar-icons/react/outline/add";
import { NotesIcon } from "@solar-icons/react/outline/notes";
import { SelectionIcon } from "@solar-icons/react/outline/selection";
import { VideoFramePlayHorizontalIcon } from "@solar-icons/react/outline/video-frame-play-horizontal";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { Panel, ReactFlowProvider, useEdgesState, useReactFlow } from "@xyflow/react";
import type { Connection, OnNodesChange, PositionChange, XYPosition } from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { useWorkflowExport } from "~/components/app/export-workflow";
import { useAssistant } from "~/components/assistant/assistant-provider";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ButtonGroup } from "~/components/ui/button-group";
import { Kbd } from "~/components/ui/kbd";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "~/components/ui/resizable";
import { toast } from "~/components/ui/toast";
import { useAnnotationShortcuts } from "~/hooks/use-annotation-shortcuts";
import { useDraftSave } from "~/hooks/use-draft-save";
import { useKeptExamples } from "~/hooks/use-kept-examples";
import { useRunStream } from "~/hooks/use-run-stream";
import { useRunWait } from "~/hooks/use-run-wait";
import { useWorkflowHistory } from "~/hooks/use-workflow-history";
import { samplesOf } from "~/lib/expressions/samples";
import type { NodeSample } from "~/lib/expressions/samples";
import { discardPreloads } from "~/lib/router/preload";
import { getNodeSamples, listenForTestWebhook, startRun, stopRun } from "~/lib/runs/functions";
import { isFinished } from "~/lib/runs/types";
import { templateStateOf, updateTemplateVersion } from "~/lib/templates/functions";
import { isEnclosed, isInside, sectionRectAround, sectionSize } from "~/lib/workflows/annotations";
import type { Rect } from "~/lib/workflows/annotations";
import {
  getWorkflow,
  publishWorkflow,
  renameWorkflow,
  setErrorWorkflow,
  setWorkflowActive,
} from "~/lib/workflows/functions";
import { edgeIdOf } from "~/lib/workflows/graph-ids";
import { fillExampleValue, setupTasksOf } from "~/lib/workflows/setup-tasks";
import type { ExampleValue } from "~/lib/workflows/setup-tasks";
import { tidyLayout } from "~/lib/workflows/tidy-layout";

import { AddNodePanel } from "./add-node-panel";
import { assignMissingPlugins } from "./assign-plugins";
import type { AddNodeSource, AnnotationPatch } from "./canvas-context";
import { ConnectPluginDialog } from "./connect-plugin-dialog";
import { EditorTopBar } from "./editor-top-bar";
import type { TriggerOption } from "./editor-top-bar";
import {
  createFlowNode,
  createNoteNode,
  createSectionNode,
  createVideoNode,
  edgeForConnection,
  freeInputOf,
  isConnectionAllowed,
  isWorkflowNode,
  rectOfNode,
  renameNodeKey,
  toAnnotationNodes,
  toFlowEdges,
  toFlowNodes,
  toGraph,
  triggerNodesOf,
  withoutStaleInputs,
} from "./graph-model";
import type { AnnotationNode, CanvasNode, FlowEdge, FlowNode } from "./graph-model";
import { NodePanel } from "./node-panel";
import type { NodePanelActions } from "./node-panel";
import type { NodeSettingsActions } from "./node-settings";
import { NodeTestDialog } from "./node-test-dialog";
import { nodeStatusesOf, stepsOfNode } from "./run-state";
import { SetupPanel } from "./setup-panel";
import type { SetupPanelActions } from "./setup-panel";
import { TemplateUpdateWarningDialog } from "./share-template";
import type { TemplateState } from "./share-template";
import { TriggerPanel, TriggerPlaceholder } from "./trigger-picker";
import { UnsavedChangesBar, UnsavedLeaveDialog, useSaveShortcut } from "./unsaved-changes";
import type { UnsavedAction } from "./unsaved-changes";
import { useCanvasNodes } from "./use-canvas-nodes";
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

function deselected<T extends CanvasNode>(items: T[]): T[] {
  return items.map((item) => (item.selected ? { ...item, selected: false } : item));
}

type ConnectPluginTarget = {
  plugin: string;
  install: string;
  nodeId?: string;
};

function Editor({
  workflow,
  connectedInstall,
  oauthError,
  setup,
}: {
  workflow: EditorWorkflow;
  connectedInstall?: string;
  oauthError?: string;
  setup?: boolean;
}) {
  const flow = useReactFlow<CanvasNode, FlowEdge>();
  const navigate = useNavigate();
  const router = useRouter();
  const { nodes, setNodes, annotations, setAnnotations, canvasNodes, onCanvasNodesChange } =
    useCanvasNodes(workflow.draftGraph);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>(
    toFlowEdges(workflow.draftGraph),
  );
  const [name, setName] = useState(workflow.name);
  const [isActive, setIsActive] = useState(workflow.isActive);
  const [errorWorkflowId, setErrorWorkflowId] = useState(workflow.errorWorkflowId);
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
  const [secretNames, setSecretNames] = useState(workflow.secretNames);
  const [setupOpen, setSetupOpen] = useState(setup ?? false);
  const { kept, keep } = useKeptExamples(workflow.id);
  const [templateState, setTemplateState] = useState<TemplateState | null>(null);
  const [connectTarget, setConnectTarget] = useState<ConnectPluginTarget | null>(null);
  const [templateWarning, setTemplateWarning] = useState<string | null>(null);
  const [updatingTemplate, setUpdatingTemplate] = useState(false);
  const [unsavedAction, setUnsavedAction] = useState<UnsavedAction | null>(null);
  const { setBeforeRequest } = useAssistant();
  const listenAttempt = useRef(0);
  const canvasRef = useRef<HTMLDivElement>(null);
  const sectionDrag = useRef<{
    origins: Map<string, XYPosition>;
    members: Map<string, XYPosition>;
  } | null>(null);

  const graphJson = JSON.stringify(toGraph(nodes, edges, annotations));
  const [initialJson] = useState(graphJson);
  const draft = useDraftSave({
    workflowId: workflow.id,
    revision: workflow.draftRevision,
    savedJson: initialJson,
    onSaved: (saved) => {
      setSavedDraftHash(saved.draftHash);
      setTriggers(saved.triggers);
    },
  });
  const notify = draft.notify;
  const saveDraft = draft.save;
  const saveDraftRef = useRef(saveDraft);
  const workflowExport = useWorkflowExport({ prepare: saveDraft });

  useEffect(() => {
    saveDraftRef.current = saveDraft;
  });

  useEffect(() => {
    setBeforeRequest(() => saveDraftRef.current());
    return () => setBeforeRequest(null);
  }, [setBeforeRequest]);

  useEffect(() => {
    notify(graphJson);
  }, [graphJson, notify]);

  const workflowId = workflow.id;

  async function refreshTemplateState() {
    try {
      const next = await templateStateOf({ data: { workflowId } });
      setTemplateState(next);
      return next;
    } catch (error) {
      report("Couldn’t load the template", error);
      return null;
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
      setNodes((existing) => assignMissingPlugins(existing, plugins, added));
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
    if (!connectedInstall && !oauthError && !setup) return;
    if (oauthError) report("Couldn’t connect the plugin", new Error(oauthError));
    const done = connectedInstall ? applyInstalledPlugin(connectedInstall) : Promise.resolve(false);
    void done.finally(() => {
      void navigate({ to: ".", search: {}, replace: true });
    });
  }, [connectedInstall, oauthError, setup, workflowId]);

  const stream = useRunStream(runId);
  const wait = useRunWait(runId, stream.run?.status);
  const samples = useMemo(
    () => ({ ...savedSamples, ...samplesOf(stream.steps) }),
    [savedSamples, stream.steps],
  );
  const statuses = nodeStatusesOf(stream.steps, stream.runningNodeIds, wait);
  const runInProgress =
    runId !== null &&
    (stream.run === null || !(isFinished(stream.run.status) || stream.run.status === "waiting"));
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
  const locked = draft.status === "conflict";
  const setupTasks = useMemo(
    () =>
      setupTasksOf({
        graph: JSON.parse(graphJson) as WorkflowGraph,
        installed: installedPlugins,
        secretNames,
        keptExamples: kept,
      }),
    [graphJson, installedPlugins, secretNames, kept],
  );
  const showsSetup = setupOpen && !locked && !picker && !selectedNode;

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
    setAnnotations((existing) => {
      const current = new Map(existing.map((annotation) => [annotation.id, annotation]));
      return toAnnotationNodes(graph).map((annotation) => {
        const kept = current.get(annotation.id);
        return kept
          ? { ...annotation, selected: kept.selected, measured: kept.measured }
          : annotation;
      });
    });
  }

  useWorkflowHistory({
    graphJson,
    dragging:
      nodes.some((node) => node.dragging) ||
      annotations.some((annotation) => annotation.dragging || annotation.resizing),
    disabled: locked,
    onRestore: restoreGraph,
  });

  useEffect(() => {
    if (selectedNodeId) setPicker(null);
  }, [selectedNodeId]);
  const hasUnpublishedChanges =
    published === null || published.hash !== savedDraftHash || draft.status !== "saved";
  const hasUnsavedChanges = draft.status === "unsaved" || draft.status === "saving";

  function workflowNodes() {
    return flow.getNodes().filter(isWorkflowNode);
  }

  function viewCenter() {
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return null;
    return flow.screenToFlowPosition({
      x: bounds.left + bounds.width / 2,
      y: bounds.top + bounds.height / 2,
    });
  }

  function freeSpotInView(current: FlowNode[]) {
    const center = viewCenter();
    if (!center) return { x: 0, y: 0 };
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
    const current = workflowNodes();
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
    const current = workflowNodes();
    if (type === "manual_trigger" && current.some((node) => node.data.nodeType === type)) {
      toast.add({
        title: "One Manual Trigger is enough",
        description: "A workflow can have only one Manual Trigger.",
      });
      return;
    }
    setPicker(null);
    const node = createFlowNode(
      type,
      positionFor(from),
      current,
      workflow.project.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    setAnnotations(deselected);
    setNodes((existing) => [...deselected(existing), node]);
    if (from) {
      const targetHandle = freeInputOf(node, []);
      setEdges((existing) => [
        ...existing,
        {
          id: edgeIdOf(from.nodeId, from.handleId, node.id, targetHandle),
          source: from.nodeId,
          sourceHandle: from.handleId,
          target: node.id,
          ...(targetHandle ? { targetHandle } : {}),
        },
      ]);
    }
  }

  function tidy() {
    if (locked) return;
    const all = flow.getNodes();
    const boxOf = (node: CanvasNode) => ({ id: node.id, ...rectOfNode(node) });
    const layout = tidyLayout({
      nodes: all.filter(isWorkflowNode).map(boxOf),
      links: flow.getEdges(),
      sections: all.filter((node) => node.type === "section").map(boxOf),
      notes: all.filter((node) => node.type === "note" || node.type === "video").map(boxOf),
    });
    setNodes((existing) =>
      existing.map((node) => {
        const position = layout.nodes.get(node.id);
        return position ? { ...node, position } : node;
      }),
    );
    setAnnotations((existing) =>
      existing.map((annotation) => {
        const frame = layout.sections.get(annotation.id);
        if (frame) {
          return {
            ...annotation,
            position: { x: frame.x, y: frame.y },
            width: frame.width,
            height: frame.height,
          };
        }
        const position = layout.notes.get(annotation.id);
        return position ? { ...annotation, position } : annotation;
      }),
    );
  }

  function hasRoomForAnnotation() {
    if (annotations.length < annotationsMax) return true;
    toast.add({
      title: "Too many canvas blocks",
      description: `A workflow can have up to ${annotationsMax} notes, sections and videos.`,
    });
    return false;
  }

  function addNote() {
    if (locked || !hasRoomForAnnotation()) return;
    const note = createNoteNode(viewCenter() ?? { x: 0, y: 0 });
    setNodes(deselected);
    setAnnotations((existing) => [...deselected(existing), note]);
  }

  function addVideo() {
    if (locked || !hasRoomForAnnotation()) return;
    const video = createVideoNode(viewCenter() ?? { x: 0, y: 0 });
    setNodes(deselected);
    setAnnotations((existing) => [...deselected(existing), video]);
  }

  function addSection() {
    if (locked || !hasRoomForAnnotation()) return;
    const around = sectionRectAround(
      workflowNodes()
        .filter((node) => node.selected)
        .map(rectOfNode),
    );
    if (around && Math.max(around.width, around.height) > annotationSizeMax) {
      toast.add({
        title: "The section would be too large",
        description: "Select nodes that are closer together to frame them in a section.",
      });
      return;
    }
    const center = viewCenter() ?? { x: 0, y: 0 };
    const section = createSectionNode(
      around ?? {
        x: Math.round(center.x - sectionSize.width / 2),
        y: Math.round(center.y - sectionSize.height / 2),
        ...sectionSize,
      },
    );
    setNodes(deselected);
    setAnnotations((existing) => [...deselected(existing), section]);
  }

  useAnnotationShortcuts({ note: addNote, section: addSection, video: addVideo });

  function changeAnnotation(id: string, patch: AnnotationPatch) {
    setAnnotations((existing) =>
      existing.map((annotation) =>
        annotation.id === id
          ? ({ ...annotation, data: { ...annotation.data, ...patch } } as AnnotationNode)
          : annotation,
      ),
    );
  }

  function isMemberOf(item: CanvasNode, frame: Rect) {
    const rect = rectOfNode(item);
    return isWorkflowNode(item) ? isInside(rect, frame) : isEnclosed(rect, frame);
  }

  function startNodeDrag(_event: unknown, _node: CanvasNode, dragged: CanvasNode[]) {
    const frames = dragged.filter((item) => item.type === "section").map(rectOfNode);
    if (frames.length === 0) {
      sectionDrag.current = null;
      return;
    }
    const origins = new Map(dragged.map((item) => [item.id, item.position]));
    const members = new Map<string, XYPosition>();
    for (const item of flow.getNodes()) {
      if (origins.has(item.id)) continue;
      if (frames.some((frame) => isMemberOf(item, frame))) members.set(item.id, item.position);
    }
    sectionDrag.current = { origins, members };
  }

  function draggedMemberMoves(
    drag: NonNullable<typeof sectionDrag.current>,
    moves: PositionChange[],
  ): PositionChange[] | null {
    const move = moves.find((change) => drag.origins.has(change.id));
    const origin = move && drag.origins.get(move.id);
    if (!move?.position || !origin) return null;
    if (!move.dragging) sectionDrag.current = null;
    const dx = move.position.x - origin.x;
    const dy = move.position.y - origin.y;
    return Array.from(drag.members, ([id, start]) => ({
      id,
      type: "position",
      position: { x: start.x + dx, y: start.y + dy },
    }));
  }

  function nudgedMemberMoves(moves: PositionChange[]): PositionChange[] {
    const current = flow.getNodes();
    const byId = new Map(current.map((item) => [item.id, item]));
    const shifts = moves.flatMap((change) => {
      const section = byId.get(change.id);
      if (change.dragging || !change.position || section?.type !== "section") return [];
      const dx = change.position.x - section.position.x;
      const dy = change.position.y - section.position.y;
      return dx === 0 && dy === 0 ? [] : [{ frame: rectOfNode(section), dx, dy }];
    });
    if (shifts.length === 0) return [];
    const moving = new Set(moves.map((change) => change.id));
    return current.flatMap((item): PositionChange[] => {
      if (moving.has(item.id)) return [];
      const shift = shifts.find(({ frame }) => isMemberOf(item, frame));
      if (!shift) return [];
      const position = { x: item.position.x + shift.dx, y: item.position.y + shift.dy };
      return [{ id: item.id, type: "position", position }];
    });
  }

  // Pointer drags place members relative to where the drag began, so the final drag change
  // cannot move them twice. Arrow keys report dragging: false and shift members by the frame's
  // offset. Resizing from a top or left handle reports no dragging flag and must not carry members.
  const changeCanvasNodes: OnNodesChange<CanvasNode> = (changes) => {
    const moves = changes.getByType("position").filter((change) => change.dragging !== undefined);
    if (moves.length > 0) {
      const drag = sectionDrag.current;
      changes.add((drag && draggedMemberMoves(drag, moves)) ?? nudgedMemberMoves(moves));
    }
    onCanvasNodesChange(changes);
  };

  function connect(connection: Connection) {
    const edge = edgeForConnection(connection, workflowNodes(), flow.getEdges());
    if (edge) setEdges((existing) => [...existing, edge]);
  }

  function patchNode(nodeId: string, patch: Partial<FlowNode["data"]>) {
    setNodes((existing) =>
      existing.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, ...patch } } : node,
      ),
    );
  }

  function changeConfig(nodeId: string, field: string, value: JsonValue) {
    const withValue = (node: FlowNode): FlowNode =>
      node.id === nodeId
        ? { ...node, data: { ...node.data, config: { ...node.data.config, [field]: value } } }
        : node;
    const changed = workflowNodes().map(withValue);
    setNodes((existing) => existing.map(withValue));
    setEdges((existing) => withoutStaleInputs(changed, existing));
  }

  async function run(triggerNodeId: string) {
    setStarting(true);
    try {
      if (await saveDraft()) {
        const started = await startRun({
          data: { workflowId: workflow.id, triggerNodeId, mode: "draft" },
        });
        discardPreloads(router);
        setRunId(started.runId);
      }
    } catch (error) {
      report("Couldn’t start the run", error);
    }
    setStarting(false);
  }

  async function listen(nodeId: string) {
    const attempt = ++listenAttempt.current;
    setListeningNodeId(nodeId);
    try {
      const result = (await saveDraft())
        ? await listenForTestWebhook({ data: { workflowId: workflow.id, nodeId } })
        : null;
      if (result && attempt === listenAttempt.current) {
        if (result.runId) {
          setRunId(result.runId);
        } else {
          toast.add({
            title: "No request arrived",
            description: "Listening stopped after two minutes. Start it again when you are ready.",
          });
        }
      }
    } catch (error) {
      if (attempt === listenAttempt.current) report("Couldn’t listen for a request", error);
    }
    if (attempt === listenAttempt.current) setListeningNodeId(null);
  }

  function cancelListen() {
    listenAttempt.current++;
    setListeningNodeId(null);
  }

  async function stop() {
    if (!runId) return;
    try {
      await stopRun({ data: { runId } });
      discardPreloads(router);
    } catch (error) {
      report("Couldn’t stop the run", error);
    }
  }

  async function publishDraft(updateTemplate: boolean, acknowledgeWarnings: boolean) {
    if (!(await saveDraft())) return;
    const result = await publishWorkflow({
      data: {
        workflowId: workflow.id,
        ...(updateTemplate ? { updateTemplate: true } : {}),
        ...(acknowledgeWarnings ? { acknowledgeWarnings: true } : {}),
      },
    });
    discardPreloads(router);
    setPublished({
      snapshotId: result.snapshotId,
      version: result.version,
      hash: result.hash,
    });
    setTriggers(result.triggers);
    setIsActive(result.isActive);
    await refreshTemplateState();
    if (result.templateError) {
      setTemplateWarning(result.templateError);
      toast.add({
        type: "warning",
        title: `Published version ${result.version}`,
        description: result.activationError
          ? `The template was not updated and the workflow is still off. ${result.activationError}`
          : "The workflow was published, but the template was not updated.",
      });
      return;
    }
    if (result.activationError) {
      toast.add({
        type: "warning",
        title: `Published version ${result.version}`,
        description: `The workflow is still off. ${result.activationError}`,
      });
      return;
    }
    toast.add({
      type: "success",
      title: `Published version ${result.version}`,
      description:
        updateTemplate && result.templateVersion
          ? `The template is now version ${result.templateVersion}.`
          : result.isActive
            ? "Webhooks now run this version."
            : "Turn the workflow on to accept webhook requests.",
    });
  }

  async function publish(updateTemplate = false, acknowledgeWarnings = false) {
    setPublishing(true);
    try {
      await publishDraft(updateTemplate, acknowledgeWarnings);
    } catch (error) {
      report("Couldn’t publish", error);
    }
    setPublishing(false);
  }

  async function saveFromBar() {
    if (unsavedAction !== null || publishing) return;
    setUnsavedAction("save");
    await saveDraft();
    setUnsavedAction(null);
  }

  async function publishFromBar() {
    setUnsavedAction("publish");
    await publish();
    setUnsavedAction(null);
  }

  useSaveShortcut(() => void saveFromBar());

  async function retryTemplateUpdate() {
    const templateId = templateState?.template?.id;
    if (!templateId) return;
    setUpdatingTemplate(true);
    try {
      const result = await updateTemplateVersion({
        data: { templateId, acknowledgeWarnings: true },
      });
      discardPreloads(router);
      setTemplateWarning(null);
      await refreshTemplateState();
      toast.add({
        type: "success",
        title: `Updated the template to version ${result.version}`,
      });
    } catch (error) {
      report("Couldn’t update the template", error);
    }
    setUpdatingTemplate(false);
  }

  function startConnectPlugin(nodeId: string, plugin: string, install: string, _label: string) {
    setConnectTarget({ plugin, install, nodeId });
  }

  function closeConnectPlugin(open: boolean) {
    if (!open) setConnectTarget(null);
  }

  async function assignConnectedPlugin(installed: { id: string; plugin: string; type: string }) {
    const askedByNodeId = connectTarget?.nodeId;
    setConnectTarget(null);
    const plugins = await refreshInstalledPlugins();
    setNodes((existing) => assignMissingPlugins(existing, plugins, installed, askedByNodeId));
  }

  function openSetup() {
    setPicker(null);
    setNodes(deselected);
    setSetupOpen(true);
  }

  function fillExample(example: ExampleValue, value: string) {
    setNodes((existing) =>
      existing.map((node) => {
        const config = fillExampleValue({ id: node.id, config: node.data.config }, example, value);
        return config === node.data.config ? node : { ...node, data: { ...node.data, config } };
      }),
    );
  }

  function openNode(nodeId: string) {
    setNodes((existing) => existing.map((node) => ({ ...node, selected: node.id === nodeId })));
    void flow.fitView({ nodes: [{ id: nodeId }], maxZoom: 1, duration: 200 });
  }

  async function rename(next: string) {
    const previous = name;
    setName(next);
    try {
      await renameWorkflow({ data: { workflowId: workflow.id, name: next } });
      discardPreloads(router);
    } catch (error) {
      setName(previous);
      report("Couldn’t rename the workflow", error);
    }
  }

  async function changeActive(next: boolean) {
    setIsActive(next);
    try {
      await setWorkflowActive({ data: { workflowId: workflow.id, isActive: next } });
      discardPreloads(router);
    } catch (error) {
      setIsActive(!next);
      report(next ? "Couldn’t turn the workflow on" : "Couldn’t turn the workflow off", error);
    }
  }

  async function changeErrorWorkflow(next: string | null) {
    const previous = errorWorkflowId;
    setErrorWorkflowId(next);
    try {
      await setErrorWorkflow({ data: { workflowId: workflow.id, errorWorkflowId: next } });
    } catch (error) {
      setErrorWorkflowId(previous);
      report("Couldn’t change the error workflow", error);
    }
  }

  const settingsActions: NodeSettingsActions = {
    onConfigChange: changeConfig,
    onKeyChange: (nodeId, key) => setNodes((existing) => renameNodeKey(existing, nodeId, key)),
    onErrorModeChange: (nodeId, onError) => {
      patchNode(nodeId, { onError });
      if (onError === "errorOutput") return;
      setEdges((existing) =>
        existing.filter((edge) => edge.source !== nodeId || edge.sourceHandle !== errorHandle),
      );
    },
    onRunSettingsChange: (nodeId, settings) => patchNode(nodeId, settings),
    onApprovalChange: (nodeId, needsApproval) => patchNode(nodeId, { needsApproval }),
    onListen: (nodeId) => void listen(nodeId),
    onCancelListen: cancelListen,
    onConnectPlugin: startConnectPlugin,
  };

  const setupActions: SetupPanelActions = {
    onConnect: (plugin, install) => setConnectTarget({ plugin, install }),
    onUsePlugin: (plugin, type, id) =>
      setNodes((existing) =>
        assignMissingPlugins(existing, installedPlugins, { plugin, type, id }),
      ),
    onSecretSaved: (saved) => setSecretNames((existing) => [...existing, saved]),
    onFillExample: fillExample,
    onKeepExample: (example) => keep(example.id),
    onOpenNode: openNode,
    onClose: () => setSetupOpen(false),
  };

  const panelActions: NodePanelActions = {
    ...settingsActions,
    onDelete: (nodeId) => void flow.deleteElements({ nodes: [{ id: nodeId }] }),
    onClose: () => setNodes(deselected),
    onTest: setTestNodeId,
  };

  return (
    <div className="bg-surface-main text-fg-secondary flex h-full flex-col">
      <EditorTopBar
        workflowId={workflow.id}
        projectSlug={workflow.project.slug}
        projectName={workflow.project.name}
        name={name}
        saveStatus={draft.status}
        published={published}
        isActive={isActive}
        triggers={triggerOptions}
        run={stream.run}
        runId={runId}
        starting={starting}
        listening={listeningNodeId !== null}
        publishing={publishing}
        canPublish={hasUnpublishedChanges}
        hasUnpublishedChanges={hasUnpublishedChanges}
        templateState={templateState}
        onRename={(next) => void rename(next)}
        onActiveChange={(next) => void changeActive(next)}
        errorWorkflowId={errorWorkflowId}
        workflows={workflow.workflows}
        onErrorWorkflowChange={(next) => void changeErrorWorkflow(next)}
        onRun={(nodeId) => void run(nodeId)}
        onListen={(nodeId) => void listen(nodeId)}
        onCancelListen={cancelListen}
        onStop={() => void stop()}
        onPublish={() => void publish()}
        onPublishAndUpdateTemplate={() => void publish(true)}
        onRefreshTemplate={refreshTemplateState}
        onExport={() => void workflowExport.exportWorkflow({ id: workflow.id, name })}
      />
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel id="canvas" minSize={320}>
          <div ref={canvasRef} className="relative size-full">
            <WorkflowCanvas
              nodes={canvasNodes}
              edges={edges}
              context={{
                readOnly: locked,
                dimIdle: false,
                statuses,
                onPickNode: (from) => setPicker({ kind: "node", from }),
                onAnnotationChange: changeAnnotation,
              }}
              onNodesChange={changeCanvasNodes}
              onEdgesChange={onEdgesChange}
              onConnect={connect}
              onNodeDragStart={startNodeDrag}
              onNodeDragStop={() => {
                sectionDrag.current = null;
              }}
              onTidy={tidy}
              deletable={testedNode === undefined}
              isValidConnection={(connection) =>
                isConnectionAllowed(connection, workflowNodes(), flow.getEdges())
              }
            >
              {locked ? null : (
                <Panel position="top-left" className="flex gap-2">
                  {nodes.length > 0 ? (
                    <Button variant="secondary" onClick={() => setPicker({ kind: "node" })}>
                      <AddIcon data-icon="inline-start" />
                      Add node
                    </Button>
                  ) : null}
                  <ButtonGroup>
                    <Button variant="outline" onClick={addNote}>
                      <NotesIcon data-icon="inline-start" />
                      Note
                      <Kbd>N</Kbd>
                    </Button>
                    <Button variant="outline" onClick={addSection}>
                      <SelectionIcon data-icon="inline-start" />
                      Section
                      <Kbd>S</Kbd>
                    </Button>
                    <Button variant="outline" onClick={addVideo}>
                      <VideoFramePlayHorizontalIcon data-icon="inline-start" />
                      Video
                      <Kbd>V</Kbd>
                    </Button>
                  </ButtonGroup>
                  {setupTasks.count > 0 ? (
                    <Button variant="secondary" aria-expanded={showsSetup} onClick={openSetup}>
                      <ChecklistIcon data-icon="inline-start" />
                      Set up
                      <Badge>{setupTasks.count}</Badge>
                    </Button>
                  ) : null}
                </Panel>
              )}
            </WorkflowCanvas>
            {nodes.length === 0 ? (
              <TriggerPlaceholder disabled={locked} onOpen={() => setPicker({ kind: "trigger" })} />
            ) : null}
            {!locked && (hasUnsavedChanges || unsavedAction === "publish") ? (
              <UnsavedChangesBar
                pending={unsavedAction}
                busy={unsavedAction !== null || publishing || draft.status === "saving"}
                onDiscard={() => restoreGraph(draft.savedGraphJson())}
                onSave={() => void saveFromBar()}
                onPublish={() => void publishFromBar()}
              />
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
                secretNames={secretNames}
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
        ) : showsSetup ? (
          <>
            <ResizableHandle />
            <ResizablePanel
              id="setup-panel"
              defaultSize={400}
              minSize={340}
              maxSize={720}
              groupResizeBehavior="preserve-pixel-size"
            >
              <SetupPanel
                tasks={setupTasks}
                projectId={workflow.project.id}
                actions={setupActions}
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
          secretNames={secretNames}
          workflows={workflow.workflows}
          installedPlugins={installedPlugins}
          samples={samples}
          actions={settingsActions}
          onSave={saveDraft}
          onClose={() => setTestNodeId(null)}
        />
      ) : null}
      {connectTarget ? (
        <ConnectPluginDialog
          projectId={workflow.project.id}
          pluginId={connectTarget.plugin}
          installType={connectTarget.install}
          returnTo={`/p/${workflow.project.slug}/${workflow.id}${setupOpen ? "?setup=true" : ""}`}
          nodes={nodes.map((node) => ({ type: node.data.nodeType, config: node.data.config }))}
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
      <UnsavedLeaveDialog hasUnsavedChanges={hasUnsavedChanges} onSave={saveDraft} />
      {workflowExport.dialog}
    </div>
  );
}

export function WorkflowEditor({
  workflow,
  connectedInstall,
  oauthError,
  setup,
}: {
  workflow: EditorWorkflow;
  connectedInstall?: string;
  oauthError?: string;
  setup?: boolean;
}) {
  return (
    <ReactFlowProvider>
      <Editor
        workflow={workflow}
        connectedInstall={connectedInstall}
        oauthError={oauthError}
        setup={setup}
      />
    </ReactFlowProvider>
  );
}

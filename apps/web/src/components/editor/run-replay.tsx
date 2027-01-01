import { CheckCircleIcon as CheckCircleBoldIcon } from "@solar-icons/react/bold/check-circle";
import { CloseCircleIcon as CloseCircleBoldIcon } from "@solar-icons/react/bold/close-circle";
import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { StopIcon as StopBoldIcon } from "@solar-icons/react/bold/stop";
import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { ArrowLeftIcon } from "@solar-icons/react/outline/arrow-left";
import { PenIcon } from "@solar-icons/react/outline/pen";
import { RestartIcon } from "@solar-icons/react/outline/restart";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { ReactFlowProvider, useEdgesState } from "@xyflow/react";
import { useMemo, useState } from "react";

import { Link } from "~/components/app/link";
import { NodeGlyph } from "~/components/app/plugin-logo";
import { RunStatusBadge } from "~/components/app/run-status";
import { AssistantTrigger } from "~/components/assistant/assistant-trigger";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "~/components/ui/resizable";
import { Separator } from "~/components/ui/separator";
import { Spinner } from "~/components/ui/spinner";
import { toast } from "~/components/ui/toast";
import { useRunStream } from "~/hooks/use-run-stream";
import { useRunWait } from "~/hooks/use-run-wait";
import type { RunTrigger } from "~/lib/db/schema";
import { durationOf, formatDateTime, formatDuration } from "~/lib/format";
import { discardPreloads } from "~/lib/router/preload";
import type { getRun } from "~/lib/runs/functions";
import { replayRun, resumeRun, stopRun } from "~/lib/runs/functions";
import { loopSummaryOf, stepPassesOf } from "~/lib/runs/loop-passes";
import type { StepPass } from "~/lib/runs/loop-passes";
import { isFinished } from "~/lib/runs/types";
import type { StepView } from "~/lib/runs/types";

import { toFlowEdges } from "./graph-model";
import type { FlowEdge, FlowNode } from "./graph-model";
import { nodeViewOf } from "./node-icons";
import { nodeStatusesOf, stepsOfNode } from "./run-state";
import { RunWaitNotice } from "./run-wait";
import { ErrorBlock, JsonBlock, StepDetails, triesOf } from "./step-details";
import { useCanvasNodes } from "./use-canvas-nodes";
import { WorkflowCanvas } from "./workflow-canvas";

export type ReplayRun = Awaited<ReturnType<typeof getRun>>;

const triggerLabels: Record<RunTrigger, string> = {
  manual: "Started by hand",
  webhook: "Started by a webhook",
  schedule: "Started by a schedule",
  workflow: "Started by another workflow",
  mcp: "Started by an AI agent",
  api: "Started over the API",
  form: "Started by a form",
  poll: "Started when a poll found a new item",
  error: "Started because another workflow failed",
};

function passLabelOf(passes: StepPass[]) {
  return `pass ${passes.map((item) => item.pass + 1).join(" › ")}`;
}

function passNoteOf(passes: StepPass[]) {
  return passes.map((item) => `Pass ${item.pass + 1} of ${item.loopKey}`).join(", ");
}

function StepRow({
  step,
  node,
  passes,
  position,
  active,
  related,
  onSelect,
}: {
  step: StepView;
  node: FlowNode | undefined;
  passes: StepPass[] | undefined;
  position: number;
  active: boolean;
  related: boolean;
  onSelect: () => void;
}) {
  const definition = node ? nodeViewOf(node.data.nodeType).definition : null;
  const tries = triesOf(step);

  return (
    <li>
      <button
        type="button"
        data-active={active}
        data-related={related}
        onClick={onSelect}
        className="text-fg-secondary hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-ring data-[related=true]:bg-surface-hover data-[active=true]:bg-surface-raised data-[active=true]:text-fg-primary flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[13px]/5 tracking-[-0.005em] transition-colors duration-150 outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        <span className="text-fg-faint w-5 shrink-0 text-right font-mono text-[11.5px]/4 tabular-nums">
          {position}
        </span>
        {node ? <NodeGlyph definition={definition} className="text-fg-tertiary size-4" /> : null}
        <span className="min-w-0 grow truncate">
          {node ? nodeViewOf(node.data.nodeType).label : "Removed node"}
          {node ? (
            <span className="text-fg-muted ms-2 font-mono text-[11.5px]/4">{node.data.key}</span>
          ) : null}
        </span>
        {tries > 1 ? <Badge variant="warning">{tries} tries</Badge> : null}
        {passes ? (
          <span
            title={passNoteOf(passes)}
            className="text-fg-muted shrink-0 text-[12px]/4 tabular-nums"
          >
            {passLabelOf(passes)}
          </span>
        ) : null}
        <span className="text-fg-muted shrink-0 text-[12px]/4 tabular-nums">
          {formatDuration(step.finishedAt - step.startedAt)}
        </span>
        {step.status === "success" ? (
          <CheckCircleBoldIcon
            aria-label="Succeeded"
            className="text-status-live size-4 shrink-0"
          />
        ) : (
          <CloseCircleBoldIcon aria-label="Failed" className="text-status-down size-4 shrink-0" />
        )}
      </button>
    </li>
  );
}

function Replay({ data }: { data: ReplayRun }) {
  const { nodes, setNodes, canvasNodes, onCanvasNodesChange } = useCanvasNodes(data.graph);
  const [edges, , onEdgesChange] = useEdgesState<FlowEdge>(toFlowEdges(data.graph));
  const [pickedStepId, setPickedStepId] = useState<string | null>(null);
  const stream = useRunStream(data.run.id, {
    run: data.run,
    steps: data.steps,
    runningNodeIds: data.runningNodeIds,
  });
  const run = stream.run ?? data.run;
  const steps = stream.steps;
  const finished = isFinished(run.status);
  const wait = useRunWait(run.id, run.status);
  const waiting = run.status === "waiting";
  const statuses = nodeStatusesOf(steps, stream.runningNodeIds, wait);
  const selectedNode = nodes.find((node) => node.selected);
  const nodeSteps = selectedNode ? stepsOfNode(steps, selectedNode.id) : [];
  const activeStep = nodeSteps.find((step) => step.id === pickedStepId) ?? nodeSteps[0];
  const stepPasses = useMemo(() => stepPassesOf(data.graph, steps), [data.graph, steps]);
  const activePasses = activeStep ? stepPasses.get(activeStep.id) : undefined;
  const activeNote =
    activeStep && selectedNode?.data.nodeType === "loop"
      ? loopSummaryOf(activeStep)
      : activePasses
        ? passNoteOf(activePasses)
        : null;
  const params = { projectSlug: data.projectSlug, workflowId: run.workflowId };
  const navigate = useNavigate();
  const router = useRouter();
  const [replaying, setReplaying] = useState(false);

  function selectStep(step: StepView) {
    setPickedStepId(step.id);
    setNodes((existing) =>
      existing.map((node) =>
        node.selected === (node.id === step.nodeId)
          ? node
          : { ...node, selected: node.id === step.nodeId },
      ),
    );
  }

  async function replay(mode: "same" | "draft") {
    setReplaying(true);
    try {
      const started = await replayRun({ data: { runId: run.id, mode } });
      discardPreloads(router);
      await navigate({
        to: "/p/$projectSlug/$workflowId/runs/$runId",
        params: { ...params, runId: started.runId },
      });
    } catch (error) {
      setReplaying(false);
      toast.add({
        type: "error",
        title: "Couldn’t replay the run",
        description: error instanceof Error ? error.message : "Something went wrong.",
      });
    }
  }

  async function stop() {
    try {
      await stopRun({ data: { runId: run.id } });
      discardPreloads(router);
    } catch (error) {
      toast.add({
        type: "error",
        title: "Couldn’t stop the run",
        description: error instanceof Error ? error.message : "Something went wrong.",
      });
    }
  }

  function isAwaited(nodeId: string) {
    return nodeId === wait?.nodeId || nodeId === wait?.approval?.nodeId;
  }

  function refresh() {
    discardPreloads(router);
  }

  async function resume() {
    try {
      await resumeRun({ data: { runId: run.id } });
      discardPreloads(router);
    } catch (error) {
      toast.add({
        type: "error",
        title: "Couldn’t resume the run",
        description: error instanceof Error ? error.message : "Something went wrong.",
      });
    }
  }

  return (
    <div className="bg-surface-main text-fg-secondary flex h-svh flex-col">
      <header className="border-edge bg-surface-main flex h-12 shrink-0 items-center gap-3 border-b-[0.5px] px-3">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to runs"
            nativeButton={false}
            render={
              <Link
                to="/p/$projectSlug/runs"
                params={{ projectSlug: data.projectSlug }}
                search={{ workflow: run.workflowId }}
              />
            }
          >
            <ArrowLeftIcon />
          </Button>
          <Link
            to="/p/$projectSlug/$workflowId"
            params={params}
            className="text-fg-tertiary hover:text-fg-primary focus-visible:outline-ring truncate rounded-[6px] px-1.5 text-[13px]/7 tracking-[-0.005em] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {data.workflowName}
          </Link>
          <span aria-hidden className="text-fg-faint text-[13px]/5">
            /
          </span>
          <h1 className="text-fg-primary px-1.5 text-[13px]/5 font-medium tracking-[-0.01em] whitespace-nowrap">
            Run <span className="font-mono text-[12.5px]">{run.id.slice(-8)}</span>
          </h1>
        </div>
        <div className="text-fg-muted flex min-w-0 items-center gap-2.5 text-[12px]/4 font-medium whitespace-nowrap">
          <RunStatusBadge status={run.status} />
          <Badge variant="outline">
            {data.version === null ? "Draft copy" : `Version ${data.version}`}
          </Badge>
          <span className="truncate">{triggerLabels[run.trigger]}</span>
          {data.source ? (
            <Link
              to="/p/$projectSlug/$workflowId/runs/$runId"
              params={{
                projectSlug: data.projectSlug,
                workflowId: data.source.workflowId,
                runId: data.source.id,
              }}
              className="text-fg-tertiary hover:text-fg-primary focus-visible:outline-ring truncate rounded-[6px] underline-offset-2 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {run.trigger === "error"
                ? `Failure of ${data.source.workflowName}`
                : `Replay of ${data.source.id.slice(-8)}`}
            </Link>
          ) : null}
          <span className="tabular-nums">{formatDateTime(run.startedAt ?? run.createdAt)}</span>
          <span className="tabular-nums">
            {formatDuration(durationOf(run.startedAt, run.finishedAt))}
          </span>
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          {wait && wait.kind !== "workflow" && wait.kind !== "approval" ? (
            <Button variant="secondary" onClick={() => void resume()}>
              <PlayBoldIcon data-icon="inline-start" />
              {wait.kind === "retry" ? "Try again now" : "Resume now"}
            </Button>
          ) : null}
          {finished ? null : (
            <Button variant="secondary" onClick={() => void stop()}>
              <StopBoldIcon data-icon="inline-start" />
              Stop
            </Button>
          )}
          <AssistantTrigger size="icon" />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="secondary" disabled={replaying}>
                  {replaying ? (
                    <Spinner data-icon="inline-start" className="text-current" />
                  ) : (
                    <RestartIcon data-icon="inline-start" />
                  )}
                  Replay
                  <AltArrowDownIcon data-icon="inline-end" className="size-3" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="min-w-64">
              <DropdownMenuGroup>
                <DropdownMenuItem onClick={() => void replay("same")}>
                  {data.version === null
                    ? "With this run’s draft copy"
                    : `With version ${data.version}, as this run used`}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void replay("draft")}>
                  With the current draft
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            nativeButton={false}
            render={<Link to="/p/$projectSlug/$workflowId" params={params} />}
          >
            <PenIcon data-icon="inline-start" />
            Open in editor
          </Button>
        </div>
      </header>
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel id="canvas" minSize={320}>
          <div className="relative size-full">
            <WorkflowCanvas
              nodes={canvasNodes}
              edges={edges}
              context={{
                readOnly: true,
                dimIdle: true,
                statuses,
                onPickNode: () => {},
              }}
              onNodesChange={onCanvasNodesChange}
              onEdgesChange={onEdgesChange}
            />
          </div>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel
          id="steps"
          defaultSize={440}
          minSize={340}
          maxSize={760}
          groupResizeBehavior="preserve-pixel-size"
        >
          <aside aria-label="Run steps" className="flex h-full min-w-0 flex-col">
            <div className="flex max-h-[42%] shrink-0 flex-col">
              <h2 className="text-fg-primary flex h-10 shrink-0 items-center gap-2 px-4 text-[13px]/5 font-medium tracking-[-0.01em]">
                Steps
                <span className="text-fg-muted text-[12px]/4 font-medium tabular-nums">
                  {steps.length}
                </span>
                {finished || waiting ? null : <Spinner className="size-3.5" />}
              </h2>
              {steps.length > 0 ? (
                <ol className="flex min-h-0 flex-col gap-px overflow-y-auto px-1.5 pb-2">
                  {steps.map((step, index) => (
                    <StepRow
                      key={step.id}
                      step={step}
                      position={index + 1}
                      node={nodes.find((node) => node.id === step.nodeId)}
                      passes={stepPasses.get(step.id)}
                      active={step.id === activeStep?.id}
                      related={step.nodeId === selectedNode?.id}
                      onSelect={() => selectStep(step)}
                    />
                  ))}
                </ol>
              ) : (
                <p className="text-fg-tertiary px-4 pb-3 text-[12.5px]/[18px] tracking-[-0.005em]">
                  {finished
                    ? "No node ran in this run."
                    : "Steps appear here as each node finishes."}
                </p>
              )}
            </div>
            <Separator />
            <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto p-4">
              {selectedNode ? (
                <>
                  <div className="flex flex-col">
                    <h3 className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
                      {nodeViewOf(selectedNode.data.nodeType).label}
                      <span className="text-fg-muted ms-2 font-mono text-[12px]/4 font-normal">
                        {selectedNode.data.key}
                      </span>
                    </h3>
                    {nodeSteps.length > 1 ? (
                      <p className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
                        Ran {nodeSteps.length} times. Pick a step above to see each one.
                      </p>
                    ) : null}
                  </div>
                  {wait?.approval && isAwaited(selectedNode.id) ? (
                    <RunWaitNotice wait={wait} runId={run.id} onDecided={refresh} />
                  ) : null}
                  {activeStep ? (
                    <StepDetails step={activeStep} note={activeNote} />
                  ) : wait?.approval && isAwaited(selectedNode.id) ? null : (
                    <p className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
                      {statuses.get(selectedNode.id) === "running"
                        ? "This node is running."
                        : statuses.get(selectedNode.id) === "waiting"
                          ? "The run is paused at this node."
                          : finished
                            ? "This node did not run."
                            : "This node has not run yet."}
                    </p>
                  )}
                </>
              ) : (
                <>
                  {run.error ? <ErrorBlock message={run.error.message} /> : null}
                  {wait ? <RunWaitNotice wait={wait} runId={run.id} onDecided={refresh} /> : null}
                  <JsonBlock title="Trigger input" value={data.input} />
                  <p className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
                    Select a node or a step to see what it received and returned.
                  </p>
                </>
              )}
            </div>
          </aside>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

export function RunReplay({ data }: { data: ReplayRun }) {
  return (
    <ReactFlowProvider>
      <Replay data={data} />
    </ReactFlowProvider>
  );
}

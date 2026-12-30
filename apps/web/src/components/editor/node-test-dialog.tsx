import type { NodeTestScope } from "@repo/engine";
import type { JsonValue } from "@repo/engine/graph";
import { outputHandlesOf } from "@repo/engine/registry";
import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { CloseIcon } from "@solar-icons/react/outline/close";
import { DangerCircleIcon } from "@solar-icons/react/outline/danger-circle";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import { messageOf, notifyError } from "~/components/app/notify";
import { NodeGlyph } from "~/components/app/plugin-logo";
import { RunStatusBadge, runTriggerLabel } from "~/components/app/run-status";
import { TimeAgo } from "~/components/app/time-ago";
import { Alert, AlertAction, AlertDescription } from "~/components/ui/alert";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { CodeInput } from "~/components/ui/code-input";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "~/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { FieldError } from "~/components/ui/field";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "~/components/ui/resizable";
import { Spinner } from "~/components/ui/spinner";
import { upstreamOf } from "~/lib/expressions/graph-scope";
import type { NodeSample } from "~/lib/expressions/samples";
import { formatDuration } from "~/lib/format";
import { getNodeTestScope, listRuns, testNode } from "~/lib/runs/functions";
import { isFinished } from "~/lib/runs/types";
import type { RunView } from "~/lib/runs/types";
import { wrappedJsonExtensions } from "~/lib/storage/json-editor";

import type { InstalledPluginOption } from "./config-fields";
import type { FlowEdge, FlowNode } from "./graph-model";
import { nodeViewOf } from "./node-icons";
import { NodeSettings } from "./node-settings";
import type { NodeSettingsActions } from "./node-settings";
import { ErrorBlock, JsonBlock } from "./step-details";

type Source = "mock" | "run";
type LoadState = { status: "loading" } | { status: "ready" } | { status: "error"; message: string };
type TestNodeResult = Awaited<ReturnType<typeof testNode>>;
type TestResult = { value: TestNodeResult; signature: string; config: Record<string, JsonValue> };

const unsavedMessage = "The workflow couldn’t be saved, so this node can’t be tested yet.";

const resultBadges = {
  success: { variant: "success", label: "Succeeded" },
  error: { variant: "destructive", label: "Failed" },
  canceled: { variant: "secondary", label: "Canceled" },
} as const;

function isRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseScope(text: string): { scope: NodeTestScope; error: null } | { error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: "This is not valid JSON." };
  }
  if (!isRecord(value))
    return { error: "The input must be an object with trigger, nodes and loop." };
  if (!("trigger" in value))
    return { error: "Add a trigger value. Use null if the node ignores it." };
  if (!isRecord(value.nodes)) return { error: "nodes must be an object of outputs by node key." };
  const loop = value.loop ?? null;
  if (
    loop !== null &&
    !(isRecord(loop) && "item" in loop && Number.isInteger(loop.index) && Number(loop.index) >= 0)
  ) {
    return { error: "loop must be null, or an object with item and a whole-number index." };
  }
  if (isRecord(loop) && loop.items !== undefined && !Array.isArray(loop.items)) {
    return { error: "loop.items must be a list of the items in the pass, or left out." };
  }
  return {
    scope: {
      trigger: value.trigger ?? null,
      nodes: value.nodes,
      loop:
        loop === null
          ? null
          : {
              item: loop.item ?? null,
              index: Number(loop.index),
              ...(Array.isArray(loop.items) ? { items: loop.items } : {}),
            },
    },
    error: null,
  };
}

function ColumnHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="border-edge-row flex h-12 shrink-0 items-center justify-between gap-3 border-b-[0.5px] px-4">
      <h3 className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">{title}</h3>
      {children}
    </div>
  );
}

function Warnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <Alert className="py-2.5">
      <DangerCircleIcon />
      <AlertDescription className="text-[12.5px]/[18px]">
        {warnings.length === 1 ? (
          warnings[0]
        ) : (
          <ul className="flex list-disc flex-col gap-1 ps-4">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        )}
      </AlertDescription>
    </Alert>
  );
}

function templateOf(node: FlowNode, nodes: FlowNode[], edges: FlowEdge[]) {
  const upstream = upstreamOf(node.id, edges);
  const outputs = Object.fromEntries(
    nodes
      .filter((other) => upstream.has(other.id) && !nodeViewOf(other.data.nodeType).isTrigger)
      .map((other) => [other.data.key, {}]),
  );
  return JSON.stringify({ trigger: {}, nodes: outputs, loop: null }, null, 2);
}

function ImportMenu({
  runs,
  error,
  disabled,
  onImport,
}: {
  runs: RunView[] | null;
  error: string | null;
  disabled: boolean;
  onImport: (from: Source, runId: string | null) => void;
}) {
  const finished = runs?.filter((run) => isFinished(run.status)) ?? [];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="secondary" size="sm" disabled={disabled}>
            Import from
            <AltArrowDownIcon data-icon="inline-end" className="text-fg-muted size-3" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        <DropdownMenuItem onClick={() => onImport("mock", null)}>Example data</DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>A run</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-72 min-w-64">
            {error ? (
              <DropdownMenuItem disabled>{error}</DropdownMenuItem>
            ) : runs === null ? (
              <DropdownMenuItem disabled>Loading runs…</DropdownMenuItem>
            ) : finished.length === 0 ? (
              <DropdownMenuItem disabled>No finished runs yet</DropdownMenuItem>
            ) : (
              finished.map((run) => (
                <DropdownMenuItem key={run.id} onClick={() => onImport("run", run.id)}>
                  <RunStatusBadge status={run.status} />
                  <span className="min-w-0 grow truncate">{runTriggerLabel(run.trigger)}</span>
                  <span className="text-fg-muted shrink-0 text-[12px]/4">
                    <TimeAgo timestamp={run.startedAt ?? run.createdAt} />
                  </span>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function OutputColumn({
  node,
  result,
  testing,
  stale,
}: {
  node: FlowNode;
  result: TestResult | null;
  testing: boolean;
  stale: boolean;
}) {
  if (testing) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <Spinner className="text-fg-tertiary mb-2 size-5" />
          <EmptyTitle>Testing</EmptyTitle>
          <EmptyDescription>The output appears here as soon as the node finishes.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  if (!result) {
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyTitle>No output yet</EmptyTitle>
          <EmptyDescription>Test the node to see what it returns for this input.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const { value } = result;
  const badge = resultBadges[value.status];
  const branches = outputHandlesOf(node.data.nodeType, result.config).filter(
    (handle) => handle.label !== null,
  );
  const taken = value.handles.map((id) => branches.find((handle) => handle.id === id)?.label ?? id);

  return (
    <div className="flex flex-col gap-3">
      <div className="text-fg-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]/4">
        <Badge variant={badge.variant}>{badge.label}</Badge>
        <span className="tabular-nums">{formatDuration(value.durationMs)}</span>
        {branches.length > 0 ? (
          <span>
            Branch{" "}
            <span className="text-fg-secondary font-medium">
              {taken.length > 0 ? taken.join(", ") : "none"}
            </span>
          </span>
        ) : null}
        {stale ? <Badge variant="warning">Out of date</Badge> : null}
      </div>
      {stale ? (
        <p className="text-fg-muted text-[12.5px]/[18px]">
          The input or settings changed after this test. Test again to see the new output.
        </p>
      ) : null}
      {value.error ? <ErrorBlock message={value.error} /> : null}
      <Warnings warnings={value.warnings} />
      <JsonBlock title="Output" value={value.output} />
      <JsonBlock title="Input" value={value.input} />
    </div>
  );
}

export function NodeTestDialog({
  workflowId,
  node,
  nodes,
  edges,
  readOnly,
  secretNames,
  workflows,
  installedPlugins,
  samples,
  actions,
  onSave,
  onClose,
}: {
  workflowId: string;
  node: FlowNode;
  nodes: FlowNode[];
  edges: FlowEdge[];
  readOnly: boolean;
  secretNames: string[];
  workflows: { id: string; name: string }[];
  installedPlugins: InstalledPluginOption[];
  samples: Record<string, NodeSample>;
  actions: NodeSettingsActions;
  onSave: () => Promise<boolean>;
  onClose: () => void;
}) {
  const view = nodeViewOf(node.data.nodeType);
  const nodeId = node.id;
  const [load, setLoad] = useState<LoadState>({ status: "ready" });
  const [runs, setRuns] = useState<RunView[] | null>(null);
  const [runsError, setRunsError] = useState<string | null>(null);
  const [scopeText, setScopeText] = useState(() => templateOf(node, nodes, edges));
  const [warnings, setWarnings] = useState<string[]>([]);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const loadAttempt = useRef(0);
  const lastRequest = useRef<{ from: Source; runId: string | null }>({ from: "mock", runId: null });
  const testingRef = useRef(false);
  const onSaveRef = useRef(onSave);

  useEffect(() => {
    onSaveRef.current = onSave;
  });

  const parsed = parseScope(scopeText);
  const signature = JSON.stringify([scopeText, node.data.config]);
  const stale = result !== null && result.signature !== signature;
  const canTest = !readOnly && !testing && load.status === "ready" && parsed.error === null;

  async function loadScope(from: Source, runId: string | null) {
    const attempt = ++loadAttempt.current;
    lastRequest.current = { from, runId };
    setLoad({ status: "loading" });
    try {
      if (!(await onSaveRef.current())) {
        if (attempt === loadAttempt.current) setLoad({ status: "error", message: unsavedMessage });
        return;
      }
      const found = await getNodeTestScope({
        data: { workflowId, nodeId, from, runId: runId ?? undefined },
      });
      if (attempt !== loadAttempt.current) return;
      setScopeText(JSON.stringify(found.scope, null, 2));
      setWarnings(found.warnings);
      setLoad({ status: "ready" });
    } catch (error) {
      if (attempt === loadAttempt.current) setLoad({ status: "error", message: messageOf(error) });
    }
  }

  useEffect(() => {
    let ignored = false;
    listRuns({ data: { workflowId } })
      .then((page) => {
        if (!ignored) setRuns(page.runs);
      })
      .catch((error: unknown) => {
        if (ignored) return;
        setRuns([]);
        setRunsError(messageOf(error));
      });
    return () => {
      ignored = true;
    };
  }, [workflowId]);

  async function test() {
    if (!canTest || parsed.error !== null || testingRef.current) return;
    testingRef.current = true;
    setTesting(true);
    const config = node.data.config;
    const testedSignature = signature;
    try {
      if (await onSave()) {
        const value = await testNode({
          data: { workflowId, nodeId, scope: parsed.scope, config },
        });
        setResult({ value, signature: testedSignature, config });
      } else {
        notifyError("Couldn’t test the node", new Error(unsavedMessage));
      }
    } catch (error) {
      notifyError("Couldn’t test the node", error);
    }
    testingRef.current = false;
    setTesting(false);
  }

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-[85vh] w-[95vw] max-w-[1400px] flex-col gap-0 p-0 sm:max-w-[1400px]"
        onKeyDownCapture={(event) => {
          if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          event.stopPropagation();
          void test();
        }}
      >
        <DialogTitle className="sr-only">Test {view.label}</DialogTitle>
        <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
          <ResizablePanel id="test-input" defaultSize="32" minSize={260}>
            <section aria-label="Input" className="flex h-full min-w-0 flex-col">
              <ColumnHeader title="Input">
                <ImportMenu
                  runs={runs}
                  error={runsError}
                  disabled={readOnly || load.status === "loading"}
                  onImport={(from, runId) => void loadScope(from, runId)}
                />
              </ColumnHeader>
              <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto p-4">
                {load.status === "loading" ? (
                  <div className="text-fg-muted flex items-center gap-2 text-[12.5px]/[18px]">
                    <Spinner className="text-fg-tertiary" />
                    Loading the input…
                  </div>
                ) : null}
                {load.status === "error" ? (
                  <Alert variant="destructive">
                    <DangerCircleIcon />
                    <AlertDescription>{load.message}</AlertDescription>
                    <AlertAction>
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() =>
                          void loadScope(lastRequest.current.from, lastRequest.current.runId)
                        }
                      >
                        Try again
                      </Button>
                    </AlertAction>
                  </Alert>
                ) : null}
                {load.status === "ready" ? <Warnings warnings={warnings} /> : null}
                <CodeInput
                  variant="code"
                  className="min-h-64 flex-1 basis-0 [&_.cm-editor]:max-h-none"
                  value={scopeText}
                  onChange={setScopeText}
                  extensions={wrappedJsonExtensions}
                  disabled={load.status === "loading"}
                  aria-invalid={parsed.error !== null}
                  aria-label="Test input"
                />
                {parsed.error !== null ? (
                  <FieldError className="px-1">{parsed.error}</FieldError>
                ) : null}
              </div>
            </section>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel id="test-settings" defaultSize="34" minSize={280}>
            <section aria-label="Settings" className="flex h-full min-w-0 flex-col">
              <div className="border-edge-row flex h-12 shrink-0 items-center gap-2 border-b-[0.5px] px-4">
                <NodeGlyph
                  definition={view.definition}
                  className="text-fg-secondary size-4 shrink-0"
                />
                <h3 className="text-fg-primary shrink-0 text-[13px]/5 font-medium tracking-[-0.01em]">
                  {view.label}
                </h3>
                <span className="text-fg-muted min-w-0 shrink truncate font-mono text-[11.5px]/4">
                  {node.data.key}
                </span>
                <span className="text-fg-muted ms-auto min-w-0 truncate text-[12px]/4">
                  Changes here edit the workflow
                </span>
              </div>
              <div className="min-h-0 grow overflow-y-auto p-4">
                <NodeSettings
                  node={node}
                  nodes={nodes}
                  edges={edges}
                  readOnly={readOnly}
                  token={undefined}
                  secretNames={secretNames}
                  workflows={workflows}
                  installedPlugins={installedPlugins}
                  samples={samples}
                  listening={false}
                  canListen={false}
                  actions={actions}
                  idPrefix={`${node.id}-test`}
                />
              </div>
            </section>
          </ResizablePanel>
          <ResizableHandle />
          <ResizablePanel id="test-output" defaultSize="34" minSize={260}>
            <section aria-label="Output" className="flex h-full min-w-0 flex-col">
              <ColumnHeader title="Output">
                <DialogClose
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Close"
                      className="text-fg-tertiary -me-1.5"
                    />
                  }
                >
                  <CloseIcon />
                </DialogClose>
              </ColumnHeader>
              <div className="flex min-h-0 grow flex-col overflow-y-auto p-4">
                <OutputColumn node={node} result={result} testing={testing} stale={stale} />
              </div>
            </section>
          </ResizablePanel>
        </ResizablePanelGroup>
        <footer className="border-edge-row flex shrink-0 items-center justify-end gap-4 border-t-[0.5px] px-5 py-3">
          <p className="text-fg-muted min-w-0 text-[12.5px]/[18px]">
            The node runs for real, so requests are sent and data is written. Tests are free and
            don’t count as runs.
          </p>
          <Button
            disabled={!canTest}
            aria-keyshortcuts="Meta+Enter Control+Enter"
            title="Test node (Ctrl or ⌘ + Enter)"
            onClick={() => void test()}
          >
            {testing ? (
              <Spinner className="text-current" />
            ) : (
              <PlayBoldIcon data-icon="inline-start" />
            )}
            Test node
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

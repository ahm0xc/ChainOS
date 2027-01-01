import { PlayIcon as PlayBoldIcon } from "@solar-icons/react/bold/play";
import { StationIcon as StationBoldIcon } from "@solar-icons/react/bold/station";
import { StopIcon as StopBoldIcon } from "@solar-icons/react/bold/stop";
import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { ArrowLeftIcon } from "@solar-icons/react/outline/arrow-left";
import { FileDownloadIcon } from "@solar-icons/react/outline/file-download";
import { HistoryIcon } from "@solar-icons/react/outline/history";
import { MenuDotsVerticalIcon } from "@solar-icons/react/outline/menu-dots-vertical";
import { SettingsIcon } from "@solar-icons/react/outline/settings";
import { ShareIcon } from "@solar-icons/react/outline/share";
import { useRef, useState } from "react";

import { Link } from "~/components/app/link";
import { RunStatusBadge } from "~/components/app/run-status";
import { AssistantTrigger } from "~/components/assistant/assistant-trigger";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { ButtonGroup } from "~/components/ui/button-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import type { SaveStatus } from "~/hooks/use-draft-save";
import type { RunView } from "~/lib/runs/types";
import { isFinished } from "~/lib/runs/types";

import { ShareTemplate } from "./share-template";
import type { ShareTemplateHandle, TemplateState } from "./share-template";
import { WorkflowSettingsPopover } from "./workflow-settings";
import type { ErrorWorkflowOption } from "./workflow-settings";

const saveLabels: Record<SaveStatus, string> = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Not saved",
  conflict: "Saving stopped",
};

export type TriggerOption = {
  nodeId: string;
  key: string;
  type: string;
  isTestable: boolean;
};

function NameField({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState(name);

  function commit() {
    const next = draft.trim();
    if (!next) {
      setDraft(name);
      return;
    }
    if (next !== name) onRename(next);
  }

  return (
    <Input
      aria-label="Workflow name"
      value={draft}
      maxLength={80}
      className="hover:border-edge-field focus-visible:bg-surface-field field-sizing-content h-7 w-auto max-w-36 min-w-24 border-transparent bg-transparent px-1.5 font-medium tracking-[-0.01em] shadow-none sm:max-w-72"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setDraft(name);
      }}
    />
  );
}

function PublishControl({
  publishing,
  canPublish,
  isPrimary,
  hasTemplate,
  onPublish,
  onPublishAndUpdateTemplate,
}: {
  publishing: boolean;
  canPublish: boolean;
  isPrimary: boolean;
  hasTemplate: boolean;
  onPublish: () => void;
  onPublishAndUpdateTemplate: () => void;
}) {
  const variant = isPrimary ? "default" : "secondary";

  if (!hasTemplate) {
    return (
      <Button variant={variant} disabled={publishing || !canPublish} onClick={onPublish}>
        {publishing ? <Spinner className="text-current" /> : null}
        Publish
      </Button>
    );
  }

  return (
    <ButtonGroup>
      <Button variant={variant} disabled={publishing || !canPublish} onClick={onPublish}>
        {publishing ? <Spinner className="text-current" /> : null}
        Publish
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant={variant}
              disabled={publishing || !canPublish}
              aria-label="Publish options"
            >
              <AltArrowDownIcon className="size-3" />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="min-w-64">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={onPublish}>Publish to this workflow</DropdownMenuItem>
            <DropdownMenuItem onClick={onPublishAndUpdateTemplate}>
              Publish and update template
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  );
}

function RunControl({
  triggers,
  busy,
  onRun,
  onListen,
}: {
  triggers: TriggerOption[];
  busy: boolean;
  onRun: (nodeId: string) => void;
  onListen: (nodeId: string) => void;
}) {
  const [only] = triggers;

  if (triggers.length <= 1 && !only?.isTestable) {
    return (
      <Button
        variant="secondary"
        disabled={busy || !only}
        onClick={() => only && onRun(only.nodeId)}
      >
        <PlayBoldIcon data-icon="inline-start" />
        Run
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="secondary" disabled={busy}>
            <PlayBoldIcon data-icon="inline-start" />
            Run
            <AltArrowDownIcon data-icon="inline-end" className="text-fg-muted size-3" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuGroup>
          {triggers.map((trigger) => (
            <DropdownMenuItem key={trigger.nodeId} onClick={() => onRun(trigger.nodeId)}>
              <PlayBoldIcon />
              <span className="truncate">
                Run from <span className="font-mono text-[12.5px]">{trigger.key}</span>
              </span>
            </DropdownMenuItem>
          ))}
          {triggers
            .filter((trigger) => trigger.isTestable)
            .map((trigger) => (
              <DropdownMenuItem
                key={`listen-${trigger.nodeId}`}
                onClick={() => onListen(trigger.nodeId)}
              >
                <StationBoldIcon />
                <span className="truncate">
                  Listen for a test request on{" "}
                  <span className="font-mono text-[12.5px]">{trigger.key}</span>
                </span>
              </DropdownMenuItem>
            ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MoreMenu({
  workflowId,
  workflowName,
  projectSlug,
  templateState,
  hasUnpublishedChanges,
  onRefreshTemplate,
  onExport,
  errorWorkflowId,
  workflows,
  onErrorWorkflowChange,
}: {
  workflowId: string;
  workflowName: string;
  projectSlug: string;
  templateState: TemplateState | null;
  hasUnpublishedChanges: boolean;
  onRefreshTemplate: () => Promise<TemplateState | null>;
  onExport: () => void;
  errorWorkflowId: string | null;
  workflows: ErrorWorkflowOption[];
  onErrorWorkflowChange: (errorWorkflowId: string | null) => void;
}) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const share = useRef<ShareTemplateHandle>(null);
  const afterClose = useRef<(() => void) | null>(null);

  function handleOpenChangeComplete(open: boolean) {
    if (open) return;
    const action = afterClose.current;
    afterClose.current = null;
    action?.();
  }

  return (
    <>
      <DropdownMenu onOpenChangeComplete={handleOpenChangeComplete}>
        <DropdownMenuTrigger
          ref={trigger}
          render={
            <Button variant="ghost" size="icon" aria-label="More actions">
              <MenuDotsVerticalIcon />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuGroup>
            <DropdownMenuItem
              onClick={() => {
                afterClose.current = () => share.current?.open();
              }}
            >
              <ShareIcon />
              Share
            </DropdownMenuItem>
            <DropdownMenuItem
              render={
                <Link
                  to="/p/$projectSlug/runs"
                  params={{ projectSlug }}
                  search={{ workflow: workflowId }}
                />
              }
            >
              <HistoryIcon />
              Runs
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onExport}>
              <FileDownloadIcon />
              Export to file
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                afterClose.current = () => setSettingsOpen(true);
              }}
            >
              <SettingsIcon />
              Settings
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <WorkflowSettingsPopover
        open={settingsOpen}
        anchor={trigger}
        onOpenChange={setSettingsOpen}
        errorWorkflowId={errorWorkflowId}
        workflows={workflows}
        onErrorWorkflowChange={onErrorWorkflowChange}
      />
      <ShareTemplate
        ref={share}
        anchor={trigger}
        workflowId={workflowId}
        workflowName={workflowName}
        state={templateState}
        hasUnpublishedChanges={hasUnpublishedChanges}
        onRefresh={onRefreshTemplate}
      />
    </>
  );
}

export function EditorTopBar({
  workflowId,
  projectSlug,
  projectName,
  name,
  saveStatus,
  published,
  isActive,
  triggers,
  run,
  runId,
  starting,
  listening,
  publishing,
  canPublish,
  hasUnpublishedChanges,
  templateState,
  onRename,
  onActiveChange,
  onRun,
  onListen,
  onCancelListen,
  onStop,
  onPublish,
  onPublishAndUpdateTemplate,
  onRefreshTemplate,
  onExport,
  errorWorkflowId,
  workflows,
  onErrorWorkflowChange,
}: {
  workflowId: string;
  projectSlug: string;
  projectName: string;
  name: string;
  saveStatus: SaveStatus;
  published: { version: number | null } | null;
  isActive: boolean;
  triggers: TriggerOption[];
  run: RunView | null;
  runId: string | null;
  starting: boolean;
  listening: boolean;
  publishing: boolean;
  canPublish: boolean;
  hasUnpublishedChanges: boolean;
  templateState: TemplateState | null;
  onRename: (name: string) => void;
  onActiveChange: (isActive: boolean) => void;
  onRun: (nodeId: string) => void;
  onListen: (nodeId: string) => void;
  onCancelListen: () => void;
  onStop: () => void;
  onPublish: () => void;
  onPublishAndUpdateTemplate: () => void;
  onRefreshTemplate: () => Promise<TemplateState | null>;
  onExport: () => void;
  errorWorkflowId: string | null;
  workflows: ErrorWorkflowOption[];
  onErrorWorkflowChange: (errorWorkflowId: string | null) => void;
}) {
  const isPublished = published !== null;
  const runInProgress =
    runId !== null && (run === null || !(isFinished(run.status) || run.status === "waiting"));

  return (
    <header className="border-edge bg-surface-main flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b-[0.5px] px-3 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Back to ${projectName}`}
          nativeButton={false}
          render={<Link to="/p/$projectSlug" params={{ projectSlug }} />}
        >
          <ArrowLeftIcon />
        </Button>
        <Link
          to="/p/$projectSlug"
          params={{ projectSlug }}
          className="text-fg-tertiary hover:text-fg-primary focus-visible:outline-ring truncate rounded-[6px] px-1.5 text-[13px]/7 tracking-[-0.005em] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          {projectName}
        </Link>
        <span aria-hidden className="text-fg-faint text-[13px]/5">
          /
        </span>
        <NameField key={name} name={name} onRename={onRename} />
      </div>
      <span aria-live="polite" className="sr-only">
        {saveLabels[saveStatus]}
      </span>
      <div className="ms-auto flex w-full shrink-0 flex-wrap items-center justify-end gap-2 min-[760px]:w-auto min-[760px]:flex-nowrap">
        {saveStatus === "conflict" ? (
          <Button variant="secondary" size="xs" onClick={() => window.location.reload()}>
            Reload
          </Button>
        ) : null}
        {listening ? (
          <Button variant="ghost" onClick={onCancelListen}>
            <Spinner />
            Listening for a request
          </Button>
        ) : null}
        {runId ? (
          <div className="flex items-center gap-2">
            {run ? (
              <RunStatusBadge status={run.status} />
            ) : (
              <Badge variant="warning">Starting</Badge>
            )}
            <Button
              variant="link"
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to="/p/$projectSlug/$workflowId/runs/$runId"
                  params={{ projectSlug, workflowId, runId }}
                />
              }
            >
              View run
            </Button>
            {runInProgress ? (
              <Button variant="secondary" onClick={onStop}>
                <StopBoldIcon data-icon="inline-start" />
                Stop
              </Button>
            ) : null}
          </div>
        ) : null}
        <div className="flex items-center gap-2 px-1">
          <Switch
            id="workflow-active"
            checked={isActive}
            disabled={!isPublished}
            onCheckedChange={onActiveChange}
          />
          <Label
            htmlFor="workflow-active"
            className="text-fg-secondary sr-only font-normal sm:not-sr-only"
          >
            Active
          </Label>
        </div>
        <AssistantTrigger size="icon" />
        <MoreMenu
          workflowId={workflowId}
          workflowName={name}
          projectSlug={projectSlug}
          templateState={templateState}
          hasUnpublishedChanges={hasUnpublishedChanges}
          onRefreshTemplate={onRefreshTemplate}
          onExport={onExport}
          errorWorkflowId={errorWorkflowId}
          workflows={workflows}
          onErrorWorkflowChange={onErrorWorkflowChange}
        />
        <RunControl
          triggers={triggers}
          busy={starting || listening || runInProgress}
          onRun={onRun}
          onListen={onListen}
        />
        <PublishControl
          publishing={publishing}
          canPublish={canPublish}
          isPrimary={saveStatus === "saved" || saveStatus === "conflict"}
          hasTemplate={templateState?.template !== null && templateState?.template !== undefined}
          onPublish={onPublish}
          onPublishAndUpdateTemplate={onPublishAndUpdateTemplate}
        />
      </div>
    </header>
  );
}

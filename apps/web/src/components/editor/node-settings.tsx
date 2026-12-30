import {
  errorModes,
  maxNodeTimeoutMs,
  maxNodeTries,
  maxRetryWaitMs,
  minNodeTimeoutMs,
  nodeKeyPattern,
  retryBackoffs,
  retryOnModes,
} from "@repo/engine/graph";
import type { ErrorMode, JsonValue, NodeRetry, RetryBackoff, RetryOn } from "@repo/engine/graph";
import { isTriggerType, nodeOf, shownConfigOf } from "@repo/engine/registry";
import { backoffWaitOf, durationTextOf, retryPolicyOf } from "@repo/engine/retry";
import { nodePermissionsOf, permissionLabelOf } from "@repo/engine/setup";
import { DangerCircleIcon } from "@solar-icons/react/outline/danger-circle";
import { useState } from "react";
import type { ReactNode } from "react";

import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { OptionSelect } from "~/components/ui/option-select";
import { Switch } from "~/components/ui/switch";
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

const errorModeOptions: { value: ErrorMode; label: string }[] = [
  { value: "stop", label: "Stop the run" },
  { value: "continue", label: "Continue" },
  { value: "errorOutput", label: "Use error output" },
];

const errorModeHelp: Record<ErrorMode, string> = {
  stop: "The run fails here and the error workflow runs, if one is set.",
  continue: "Passes { error } on through the normal output and keeps the run going.",
  errorOutput:
    "Adds an Error output. Failures follow it with { error } instead of stopping the run.",
};

function isErrorMode(value: string): value is ErrorMode {
  return errorModes.some((mode) => mode === value);
}

export type NodeSettingsActions = {
  onConfigChange: (nodeId: string, name: string, value: JsonValue) => void;
  onKeyChange: (nodeId: string, key: string) => void;
  onErrorModeChange: (nodeId: string, mode: ErrorMode) => void;
  onRunSettingsChange: (
    nodeId: string,
    settings: { retry?: NodeRetry; timeoutMs?: number },
  ) => void;
  onApprovalChange: (nodeId: string, needsApproval: boolean) => void;
  onListen: (nodeId: string) => void;
  onCancelListen: () => void;
  onConnectPlugin: (nodeId: string, plugin: string, install: string, label: string) => void;
};

const defaultRetry: NodeRetry = {
  maxTries: 3,
  waitMs: 1000,
  backoff: "exponential",
  maxWaitMs: 60_000,
  jitter: true,
  on: "transient",
};

const legacyRetryOn = "legacy";

const retryOnOptions: { value: RetryOn; label: string }[] = [
  { value: "transient", label: "Temporary errors" },
  { value: "rejected", label: "Refused requests only" },
  { value: "any", label: "Any error" },
];

const retryOnHelp: Record<RetryOn | typeof legacyRetryOn, string> = {
  transient:
    "Network errors, timeouts, rate limits and 5xx responses. A 4xx such as 400, 401, 403 or 404 fails at once, because another try gets the same answer.",
  rejected:
    "For actions that must not happen twice, such as sending an email or taking a payment. Retries only when the service turned the request away, such as a rate limit or a refused connection, and not after a timeout or a 500, when it may already have acted.",
  any: "Every failure, including ones another try cannot fix.",
  legacy:
    "Every failure, after the same wait each time. This node keeps the settings it was saved with, so it does not wait for Retry-After. Pick an option to change that.",
};

const backoffOptions: { value: RetryBackoff; label: string }[] = [
  { value: "fixed", label: "The same each time" },
  { value: "linear", label: "Longer each time" },
  { value: "exponential", label: "Doubling each time" },
];

const durationUnits = [
  { value: "ms", label: "Milliseconds", ms: 1 },
  { value: "seconds", label: "Seconds", ms: 1000 },
  { value: "minutes", label: "Minutes", ms: 60_000 },
  { value: "hours", label: "Hours", ms: 60 * 60_000 },
];

function isRetryOn(value: string): value is RetryOn {
  return retryOnModes.some((mode) => mode === value);
}

function isBackoff(value: string): value is RetryBackoff {
  return retryBackoffs.some((backoff) => backoff === value);
}

function unitOf(ms: number) {
  if (ms === 0) return durationUnits[1]!;
  return [...durationUnits].reverse().find((unit) => ms % unit.ms === 0) ?? durationUnits[0]!;
}

function scheduleOf(retry: NodeRetry) {
  const policy = retryPolicyOf(retry);
  if (!policy) return "";
  const waits = Array.from({ length: retry.maxTries - 1 }, (_, index) =>
    durationTextOf(backoffWaitOf({ ...policy, jitter: false }, index + 1)),
  );
  const upTo = policy.jitter ? "up to " : "";
  const pauses = backoffWaitOf({ ...policy, jitter: false }, retry.maxTries - 1) > 60_000;
  return [
    policy.backoff === "fixed" || waits.length === 1
      ? `Waits ${upTo}${waits[0]} before each new try.`
      : `Waits ${upTo}${waits.join(", then ")}.`,
    policy.on === "legacy"
      ? null
      : "When the service says how long to wait with Retry-After, it waits that long instead, up to 24 hours.",
    pauses
      ? "A wait over a minute pauses the run and frees its place, and does not count toward the run time limit."
      : null,
  ]
    .filter(Boolean)
    .join(" ");
}

function isSideEffectNode(node: FlowNode) {
  const definition = nodeOf(node.data.nodeType);
  if (!definition || definition.isTrigger) return false;
  if (node.data.nodeType === "http_request") {
    return node.data.config.method !== "GET" && node.data.config.method !== undefined;
  }
  return !definition.plugin.isCore;
}

function hasOwnHttpRetries(node: FlowNode) {
  return node.data.nodeType === "http_request" && Number(node.data.config.retries ?? 0) > 0;
}

function NumberSetting({
  id,
  label,
  value,
  min,
  max,
  unit,
  disabled,
  onCommit,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  disabled: boolean;
  onCommit: (value: number) => void;
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        key={value}
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        defaultValue={value}
        disabled={disabled}
        onBlur={(event) => {
          const parsed = Math.round(Number(event.currentTarget.value));
          const next = Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : value;
          if (next !== value) onCommit(next);
          else event.currentTarget.value = String(value);
        }}
      />
      <FieldDescription>
        {min} to {max} {unit}.
      </FieldDescription>
    </Field>
  );
}

function DurationSetting({
  id,
  label,
  value,
  max,
  disabled,
  description,
  onCommit,
}: {
  id: string;
  label: string;
  value: number;
  max: number;
  disabled: boolean;
  description?: string;
  onCommit: (value: number) => void;
}) {
  const unit = unitOf(value);
  const amount = value / unit.ms;
  const clamp = (ms: number) => Math.min(max, Math.max(0, Math.round(ms)));

  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex items-center gap-2">
        <Input
          key={value}
          id={id}
          type="number"
          inputMode="decimal"
          min={0}
          defaultValue={amount}
          disabled={disabled}
          className="min-w-0 grow"
          onBlur={(event) => {
            const parsed = Number(event.currentTarget.value);
            const next = Number.isFinite(parsed) ? clamp(parsed * unit.ms) : value;
            if (next !== value) onCommit(next);
            else event.currentTarget.value = String(amount);
          }}
        />
        <div className="w-36 shrink-0">
          <OptionSelect
            ariaLabel={`${label} unit`}
            value={unit.value}
            options={durationUnits}
            disabled={disabled}
            onChange={(next) => {
              const chosen = durationUnits.find((item) => item.value === next);
              if (chosen && chosen !== unit) onCommit(clamp(amount * chosen.ms));
            }}
          />
        </div>
      </div>
      {description ? <FieldDescription>{description}</FieldDescription> : null}
    </Field>
  );
}

function RetrySettings({
  idPrefix,
  node,
  retry,
  disabled,
  onChange,
}: {
  idPrefix: string;
  node: FlowNode;
  retry: NodeRetry;
  disabled: boolean;
  onChange: (retry: NodeRetry) => void;
}) {
  const on = retry.on ?? legacyRetryOn;
  const backoff = retry.backoff ?? "fixed";
  const onOptions =
    on === legacyRetryOn
      ? [...retryOnOptions, { value: legacyRetryOn, label: "Any error, as saved before" }]
      : retryOnOptions;
  const warnsOfRepeats = on !== "rejected" && isSideEffectNode(node);

  return (
    <>
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-retry-on`}>Retry on</FieldLabel>
        <OptionSelect
          id={`${idPrefix}-retry-on`}
          value={on}
          options={onOptions}
          disabled={disabled}
          onChange={(next) => {
            if (isRetryOn(next)) onChange({ ...retry, on: next });
          }}
        />
        <FieldDescription>{retryOnHelp[on]}</FieldDescription>
      </Field>
      {warnsOfRepeats ? (
        <Alert>
          <DangerCircleIcon />
          <AlertTitle>A retry can repeat the action</AlertTitle>
          <AlertDescription>
            If a try times out after the service already acted, the next try does it again, such as
            sending a second email. Choose Refused requests only if that must not happen.
          </AlertDescription>
        </Alert>
      ) : null}
      <NumberSetting
        id={`${idPrefix}-max-tries`}
        label="Max tries"
        value={retry.maxTries}
        min={2}
        max={maxNodeTries}
        unit="tries, counting the first"
        disabled={disabled}
        onCommit={(maxTries) => onChange({ ...retry, maxTries })}
      />
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-backoff`}>Wait between tries</FieldLabel>
        <OptionSelect
          id={`${idPrefix}-backoff`}
          value={backoff}
          options={backoffOptions}
          disabled={disabled}
          onChange={(next) => {
            if (isBackoff(next)) onChange({ ...retry, backoff: next });
          }}
        />
      </Field>
      <DurationSetting
        id={`${idPrefix}-retry-wait`}
        label={backoff === "fixed" ? "Wait" : "First wait"}
        value={retry.waitMs}
        max={maxRetryWaitMs}
        disabled={disabled}
        onCommit={(waitMs) => onChange({ ...retry, waitMs })}
      />
      {backoff === "fixed" ? null : (
        <DurationSetting
          id={`${idPrefix}-retry-max-wait`}
          label="Longest wait"
          value={retry.maxWaitMs ?? maxRetryWaitMs}
          max={maxRetryWaitMs}
          disabled={disabled}
          onCommit={(maxWaitMs) => onChange({ ...retry, maxWaitMs })}
        />
      )}
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor={`${idPrefix}-retry-jitter`}>Spread out waits</FieldLabel>
          <FieldDescription>
            Waits a random time between half and all of each wait, so runs that failed together do
            not all try again at the same moment.
          </FieldDescription>
        </FieldContent>
        <Switch
          id={`${idPrefix}-retry-jitter`}
          checked={retry.jitter === true}
          disabled={disabled}
          onCheckedChange={(jitter) => onChange({ ...retry, jitter })}
        />
      </Field>
      <FieldDescription>{scheduleOf(retry)}</FieldDescription>
      {retry.on !== undefined && hasOwnHttpRetries(node) ? (
        <FieldDescription>
          The Retries field above is not used while Retry on fail is on. Each try sends the request
          once.
        </FieldDescription>
      ) : null}
    </>
  );
}

function RunSettings({
  idPrefix,
  node,
  disabled,
  onChange,
}: {
  idPrefix: string;
  node: FlowNode;
  disabled: boolean;
  onChange: (settings: { retry?: NodeRetry; timeoutMs?: number }) => void;
}) {
  const { retry, timeoutMs } = node.data;
  return (
    <>
      <Field orientation="horizontal" className="justify-between">
        <FieldLabel htmlFor={`${idPrefix}-retry`}>Retry on fail</FieldLabel>
        <Switch
          id={`${idPrefix}-retry`}
          checked={retry !== undefined}
          disabled={disabled}
          onCheckedChange={(checked) => onChange({ retry: checked ? defaultRetry : undefined })}
        />
      </Field>
      {retry ? (
        <RetrySettings
          idPrefix={idPrefix}
          node={node}
          retry={retry}
          disabled={disabled}
          onChange={(next) => onChange({ retry: next })}
        />
      ) : null}
      <Field orientation="horizontal" className="justify-between">
        <FieldLabel htmlFor={`${idPrefix}-timeout`}>Time limit</FieldLabel>
        <Switch
          id={`${idPrefix}-timeout`}
          checked={timeoutMs !== undefined}
          disabled={disabled}
          onCheckedChange={(checked) => onChange({ timeoutMs: checked ? 30_000 : undefined })}
        />
      </Field>
      {timeoutMs === undefined ? null : (
        <NumberSetting
          id={`${idPrefix}-timeout-ms`}
          label="Fail after"
          value={timeoutMs / 1000}
          min={minNodeTimeoutMs / 1000}
          max={maxNodeTimeoutMs / 1000}
          unit={retry ? "seconds, for each try" : "seconds"}
          disabled={disabled}
          onCommit={(seconds) => onChange({ timeoutMs: seconds * 1000 })}
        />
      )}
    </>
  );
}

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

function agentIdsOf(node: FlowNode, nodes: FlowNode[], edges: FlowEdge[]) {
  return new Set(
    edges
      .filter((edge) => {
        const source = nodes.find((other) => other.id === edge.source);
        const handle = source ? nodeOf(source.data.nodeType)?.toolHandle : null;
        return edge.target === node.id && handle && edge.sourceHandle === handle;
      })
      .map((edge) => edge.source),
  );
}

function availablePathsOf(
  node: FlowNode,
  nodes: FlowNode[],
  edges: FlowEdge[],
  secretNames: string[],
  agents: Set<string>,
) {
  const upstream = upstreamOf(node.id, edges);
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
  const stopsRun = node.data.nodeType === "stop_and_error";
  const { definition } = view;
  const config = shownConfigOf(node.data.nodeType, node.data.config);
  const fields = (definition?.fields ?? []).filter((spec) => isFieldVisible(spec, config));
  const agents = agentIdsOf(node, nodes, edges);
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
      {agents.size > 0 ? (
        <Field orientation="horizontal">
          <FieldContent>
            <FieldLabel htmlFor={`${idPrefix}-approval`}>Ask for approval</FieldLabel>
            <FieldDescription>
              {node.data.needsApproval
                ? "Each time the agent calls this tool the run pauses until a person approves or rejects the call."
                : "The agent calls this tool without asking anyone."}
            </FieldDescription>
          </FieldContent>
          <Switch
            id={`${idPrefix}-approval`}
            checked={node.data.needsApproval === true}
            disabled={readOnly}
            onCheckedChange={(checked) => actions.onApprovalChange(node.id, checked)}
          />
        </Field>
      ) : null}
      {view.isTrigger || stopsRun ? null : (
        <Field>
          <FieldLabel htmlFor={`${idPrefix}-on-error`}>On error</FieldLabel>
          <OptionSelect
            id={`${idPrefix}-on-error`}
            value={node.data.onError}
            options={errorModeOptions}
            disabled={readOnly}
            onChange={(mode) => {
              if (isErrorMode(mode)) actions.onErrorModeChange(node.id, mode);
            }}
          />
          <FieldDescription>{errorModeHelp[node.data.onError]}</FieldDescription>
        </Field>
      )}
      {view.isTrigger || stopsRun || node.data.nodeType === "loop" ? null : (
        <RunSettings
          idPrefix={idPrefix}
          node={node}
          disabled={readOnly}
          onChange={(settings) => actions.onRunSettingsChange(node.id, settings)}
        />
      )}
      {view.isTrigger ? null : (
        <AvailableData
          paths={availablePathsOf(node, nodes, edges, secretNames, agents)}
          wrap={node.data.nodeType !== "code"}
        />
      )}
      {children}
    </FieldGroup>
  );
}

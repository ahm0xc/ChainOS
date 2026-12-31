import { defaultHandle, errorHandle, maxRetryWaitMs } from "./graph.ts";
import type { GraphEdge, GraphNode, JsonValue } from "./graph.ts";
import {
  createNodeRunner,
  isCoreLoop,
  isLoopStop,
  loopInputOf,
  loopPassesOf,
  messageOf,
  timeZoneOf,
  todayOf,
} from "./node-runner.ts";
import type { NodePause, ToolArgs } from "./node-runner.ts";
import type { NodeInput, NodeInputStatus, NodeResult, NodeToolResult } from "./plugins/contract.ts";
import { registry as builtInRegistry } from "./plugins/registry.ts";
import {
  createTryLog,
  durationTextOf,
  mayWaitLonger,
  nextWaitOf,
  notRetriedReasonOf,
  refusedPauseOf,
  retryPolicyOf,
  withFailure,
} from "./retry.ts";
import type { TryLog } from "./retry.ts";
import { createNodeTools, toolNodeIdsOf } from "./tools.ts";
import type {
  ExecuteOptions,
  ExecuteResult,
  JournalEntry,
  LoopPlan,
  PendingWait,
  RunJournal,
  StepAttempt,
  StepRecord,
  ToolApproval,
  WaitRequest,
} from "./types.ts";
import { hasCycle, loopInputIssuesOf } from "./validate.ts";

const canceled = Symbol("canceled");
const abortedByFailure = Symbol("abortedByFailure");
const suspended = Symbol("suspended");

type Suspension = { isSuspension: true; request: WaitRequest; state: JsonValue };

function isSuspension(error: unknown): error is Suspension {
  return typeof error === "object" && error !== null && "isSuspension" in error;
}

type Arrival = { status: NodeInputStatus; output: JsonValue };

type ArrivalOf = (edge: GraphEdge) => Arrival;

type NodeOutcome = { handles: string[]; output: JsonValue; failed: boolean };

const notArrived: Arrival = { status: "skipped", output: null };

function arrivalFrom(outcome: NodeOutcome, edge: GraphEdge): Arrival {
  if (!outcome.handles.includes(edge.sourceHandle)) return notArrived;
  const passedError = outcome.failed && edge.sourceHandle !== errorHandle;
  return { status: passedError ? "failed" : "arrived", output: outcome.output };
}

type NodeFailure = Error & { nodeId: string; isNodeFailure: true };

function nodeFailure(message: string, nodeId: string): NodeFailure {
  return Object.assign(new Error(message), { nodeId, isNodeFailure: true as const });
}

function suspensionOf(request: WaitRequest, state: JsonValue): Suspension {
  return { isSuspension: true, request, state };
}

function rejectionOf(approval: ToolApproval) {
  const outcome =
    approval.via === "timeout"
      ? "Nobody answered the approval request in time, so this tool call was rejected and did not run."
      : "A person rejected this tool call, so it did not run.";
  return approval.reason ? `${outcome} Reason: ${approval.reason}` : outcome;
}

function isNodeFailure(error: unknown): error is NodeFailure {
  return error instanceof Error && "isNodeFailure" in error;
}

function failed(message: string, nodeId: string | null, output: JsonValue = null): ExecuteResult {
  return { status: "error", output, error: { message, nodeId } };
}

function sleep(ms: number, signal: AbortSignal) {
  if (ms <= 0 || signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

function compareNodes(a: GraphNode, b: GraphNode) {
  return a.position.x - b.position.x || a.position.y - b.position.y || a.id.localeCompare(b.id);
}

function createSemaphore(limit: number) {
  const cap = Math.max(1, limit);
  let active = 0;
  const queue: (() => void)[] = [];
  async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= cap) {
      await new Promise<void>((resolve) => queue.push(resolve));
    } else {
      active++;
    }
    try {
      return await fn();
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  }
  return { run };
}

function createRunSignal(external?: AbortSignal) {
  const failureAbort = new AbortController();
  const combined = new AbortController();
  if (external?.aborted) combined.abort(external.reason);
  const onExternal = () => combined.abort(external?.reason);
  const onFailure = () => combined.abort(failureAbort.signal.reason);
  external?.addEventListener("abort", onExternal, { once: true });
  failureAbort.signal.addEventListener("abort", onFailure, { once: true });
  function dispose() {
    external?.removeEventListener("abort", onExternal);
    failureAbort.signal.removeEventListener("abort", onFailure);
  }
  return { signal: combined.signal, failureAbort, dispose };
}

export async function executeWorkflow(options: ExecuteOptions): Promise<ExecuteResult> {
  const { graph, limits, host } = options;
  const registry = options.registry ?? builtInRegistry;
  const installedPlugins = options.installedPlugins ?? {};

  if (hasCycle(graph)) {
    return failed("The workflow has a cycle. Use a Loop node to repeat steps.", null);
  }
  const [loopIssue] = loopInputIssuesOf(graph, registry);
  if (loopIssue) return failed(loopIssue.message, loopIssue.nodeId);
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const trigger = nodeById.get(options.triggerNodeId);
  if (!trigger || !registry.isTriggerType(trigger.type)) {
    return failed("The trigger this run started from is no longer in the workflow.", null);
  }

  const { signal, failureAbort, dispose: disposeSignal } = createRunSignal(options.signal);
  const semaphore = createSemaphore(limits.maxConcurrentNodes);

  const timezone = timeZoneOf(options.timezone);
  const today = todayOf(trigger.type, options.triggerPayload, timezone);

  const outgoing = new Map<string, GraphEdge[]>();
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge]);
  }

  function reach(start: string[]) {
    const seen = new Set<string>();
    const stack = [...start];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const edge of outgoing.get(id) ?? []) stack.push(edge.target);
    }
    return seen;
  }

  function eachTargets(loopId: string) {
    return (outgoing.get(loopId) ?? [])
      .filter((edge) => edge.sourceHandle === "each")
      .map((edge) => edge.target);
  }

  const bodies = new Map<string, Set<string>>();
  const toolNodeIds = toolNodeIdsOf(graph, registry);

  function bodyOf(loopId: string) {
    let body = bodies.get(loopId);
    if (!body) {
      body = reach(eachTargets(loopId));
      bodies.set(loopId, body);
    }
    return body;
  }

  function ownNodes(members: Set<string>) {
    const own = new Set([...members].filter((id) => !toolNodeIds.has(id)));
    for (const id of members) {
      if (nodeById.get(id)?.type !== "loop") continue;
      for (const inner of bodyOf(id)) own.delete(inner);
    }
    return own;
  }

  function ordered(own: Set<string>) {
    const waiting = new Map<string, number>();
    for (const id of own) {
      waiting.set(id, (incoming.get(id) ?? []).filter((edge) => own.has(edge.source)).length);
    }
    const order: GraphNode[] = [];
    const ready = [...own].filter((id) => waiting.get(id) === 0).map((id) => nodeById.get(id)!);
    while (ready.length > 0) {
      ready.sort(compareNodes);
      const node = ready.shift()!;
      order.push(node);
      for (const edge of outgoing.get(node.id) ?? []) {
        if (!own.has(edge.target)) continue;
        const left = (waiting.get(edge.target) ?? 0) - 1;
        waiting.set(edge.target, left);
        if (left === 0) ready.push(nodeById.get(edge.target)!);
      }
    }
    return order;
  }

  const runner = createNodeRunner({
    registry,
    triggerPayload: options.triggerPayload,
    nodes: {},
    secrets: options.secrets,
    installedPlugins,
    host,
    limits,
    signal,
    today,
    timezone,
    run: options.run,
    workflowId: options.workflowId,
    deadline: options.deadline,
  });
  const { redactor } = runner;
  const resume = options.resume ?? null;
  // Only runs that can pause keep every node result, so other runs hold no more memory than before.
  const journaling = graph.nodes.some((node) => {
    if (registry.nodeOf(node.type)?.suspends) return true;
    if (toolNodeIds.has(node.id)) return node.needsApproval === true;
    const policy = retryPolicyOf(node.retry);
    return policy !== null && mayWaitLonger(policy, limits.inlineWaitMs);
  });
  // Branches run side by side, so a result is filed under the node's place in the graph, not the order it ran in.
  const journal: RunJournal = resume?.journal ?? {
    entries: {},
    loops: {},
    parked: {},
    recorded: 0,
    seq: 0,
  };
  let pending: PendingWait | null = null;
  let lastOutput: JsonValue = null;
  let seq = journal.seq;
  let recorded = journal.recorded;
  let emitQueue = Promise.resolve();
  // A node that is retried after an approval gets the first result again, so one approval never runs a tool twice.
  const decided = new Map<string, NodeToolResult>();
  const stoppedPasses = new Set<string>();

  function setNodeOutput(key: string, value: JsonValue) {
    runner.setNodeOutput(key, value);
    lastOutput = value;
  }

  function emit(step: StepRecord) {
    const run = emitQueue.then(async () => {
      const isKept = step.status === "error" || step.approval !== undefined;
      if (!isKept && recorded >= limits.maxRecordedSteps) return;
      recorded++;
      await options.onStep({
        ...step,
        input: redactor.json(step.input),
        output: redactor.json(step.output),
        error: step.error === null ? null : redactor.text(step.error),
      });
    });
    emitQueue = run.catch(() => undefined);
    return run;
  }

  // The request of an approval is kept where the app can show it, so it is cleaned like a step is.
  function recordedRequest(request: WaitRequest): WaitRequest {
    if (request.kind !== "approval") return request;
    return {
      ...request,
      approval: { ...request.approval, args: redactor.json(request.approval.args) },
    };
  }

  async function runLoop(
    node: GraphNode,
    loopValue: JsonValue,
    setInput: (input: JsonValue) => void,
    key: string,
    started: { seq: number; startedAt: number },
    arrivalOf: ArrivalOf,
  ): Promise<NodeResult> {
    const saved = journal.loops[key];
    const plan: LoopPlan = saved
      ? (saved.plan ?? { mode: "items", items: saved.items, batchSize: 1 })
      : await runner.loopPlanOf(node, loopValue, setInput);
    if (saved) setInput(loopInputOf(plan));
    else if (journaling) {
      journal.loops[key] = {
        items: plan.mode === "items" ? plan.items : [],
        seq: started.seq,
        startedAt: started.startedAt,
        plan,
      };
    }
    const body = bodyOf(node.id);
    const entries = new Set(eachTargets(node.id));
    const passes = loopPassesOf(plan);
    const total = passes ? passes.length : plan.mode === "until" ? plan.maxPasses : 0;
    const results: JsonValue[] = [];
    for (let index = 0; index < total; index++) {
      if (options.signal?.aborted) throw canceled;
      if (failureAbort.signal.aborted) throw abortedByFailure;
      const pass = passes?.[index] ?? { item: null, index, items: [] };
      const path = `${key}#${index}/`;
      const untouched = plan.mode === "items" && plan.batchSize === 1 ? pass.item : pass.items;
      const outside: ArrivalOf = (edge) => {
        if (edge.source !== node.id) return arrivalOf(edge);
        return edge.sourceHandle === "each" ? { status: "arrived", output: untouched } : notArrived;
      };
      results.push(body.size > 0 ? await runRegion(body, entries, pass, path, outside) : untouched);
      if (stoppedPasses.delete(path)) break;
      if (plan.mode !== "until") continue;
      const loop = journal.loops[key];
      if (loop?.ended === index) break;
      if (index < (loop?.decided ?? 0)) continue;
      if (await runner.loopIsDone(plan.until, pass)) {
        if (loop) loop.ended = index;
        break;
      }
      if (loop) loop.decided = index + 1;
    }
    return { output: results, handles: ["done"] };
  }

  function throwIfAborted() {
    if (options.signal?.aborted) throw canceled;
    if (failureAbort.signal.aborted) throw abortedByFailure;
  }

  function isRetryable(error: unknown) {
    if (error === canceled || error === abortedByFailure || error === suspended) return false;
    if (isSuspension(error) || isNodeFailure(error)) return false;
    return !signal.aborted;
  }

  type Attempt = (nodeSignal: AbortSignal, log: TryLog) => Promise<NodeResult>;

  function lastTryError(error: unknown, tries: number) {
    return tries > 1 ? new Error(`${messageOf(error)} (failed after ${tries} tries)`) : error;
  }

  // Each try is noted in attempts, which the step keeps. A wait longer than a pause in memory saves
  // the run and frees its place, and the run comes back to the next try, as a Wait node does.
  async function withRetries(
    node: GraphNode,
    attempts: StepAttempt[],
    canPause: boolean,
    refusedPause: string | null,
    attempt: Attempt,
  ): Promise<NodeResult> {
    const policy = retryPolicyOf(node.retry);
    if (!policy) return withTimeout(node, (nodeSignal) => attempt(nodeSignal, createTryLog()));
    const waited = attempts.at(-1);
    // The host could not save the run for the wait, so the node fails here and On error applies.
    if (refusedPause !== null && waited) {
      delete waited.waitMs;
      waited.notRetried = `Not retried, because the run could not pause for the next try. ${refusedPause}`;
      throw lastTryError(new Error(waited.error ?? refusedPause), attempts.length);
    }
    for (;;) {
      const log = createTryLog();
      const startedAt = Date.now();
      try {
        const result = await withTimeout(node, (nodeSignal) => attempt(nodeSignal, log));
        if (attempts.length > 0) attempts.push({ startedAt, finishedAt: Date.now(), error: null });
        return result;
      } catch (error) {
        if (!isRetryable(error)) throw error;
        const tries = attempts.length + 1;
        const failure = log.failureOf(error);
        const tried = { startedAt, finishedAt: Date.now(), error: redactor.text(messageOf(error)) };
        const notRetried = notRetriedReasonOf(policy, failure);
        if (notRetried) {
          attempts.push({ ...tried, notRetried });
          throw lastTryError(error, tries);
        }
        if (tries >= policy.maxTries) {
          attempts.push(tried);
          throw lastTryError(error, tries);
        }
        const { waitMs, retryAfter } = nextWaitOf(policy, tries, failure);
        const asked = retryAfter ? { retryAfter: true } : {};
        if (waitMs > maxRetryWaitMs) {
          attempts.push({
            ...tried,
            ...asked,
            notRetried: `Not retried, because the service asked to wait ${durationTextOf(waitMs)}, which is longer than a retry can wait.`,
          });
          throw lastTryError(error, tries);
        }
        if (waitMs > limits.inlineWaitMs && !canPause) {
          attempts.push({
            ...tried,
            ...asked,
            notRetried: `Not retried, because the next try was due in ${durationTextOf(waitMs)}, and a node an agent uses as a tool waits ${durationTextOf(limits.inlineWaitMs)} at most.`,
          });
          throw lastTryError(error, tries);
        }
        attempts.push({ ...tried, waitMs, ...asked });
        if (waitMs > limits.inlineWaitMs) {
          throw suspensionOf(
            {
              kind: "retry",
              until: Date.now() + waitMs,
              maxTries: policy.maxTries,
              attempts: [...attempts],
            },
            null,
          );
        }
        await sleep(waitMs, signal);
        throwIfAborted();
      }
    }
  }

  async function withTimeout(
    node: GraphNode,
    attempt: (nodeSignal: AbortSignal) => Promise<NodeResult>,
  ): Promise<NodeResult> {
    if (node.timeoutMs === undefined) return attempt(signal);
    const timeout = new AbortController();
    const nodeSignal = AbortSignal.any([signal, timeout.signal]);
    const seconds = node.timeoutMs / 1000;
    const timedOut = withFailure(
      new Error(`The node timed out after ${seconds} ${seconds === 1 ? "second" : "seconds"}.`),
      { kind: "transient", reason: "a timeout", retryAfterMs: null },
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expiry = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        timeout.abort(timedOut);
        reject(timedOut);
      }, node.timeoutMs);
    });
    try {
      return await Promise.race([attempt(nodeSignal), expiry]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function replayNode(
    node: GraphNode,
    loopValue: JsonValue,
    key: string,
    entry: JournalEntry,
    arrivalOf: ArrivalOf,
  ): Promise<NodeOutcome> {
    const loop = journal.loops[key];
    if (loop) await runLoop(node, loopValue, () => undefined, key, loop, arrivalOf);
    setNodeOutput(node.key, entry.output);
    return { handles: entry.handles, output: entry.output, failed: entry.failed === true };
  }

  function inputsOf(node: GraphNode, arrivalOf: ArrivalOf): NodeInput[] {
    return (incoming.get(node.id) ?? []).map((edge) => ({
      handle: edge.targetHandle ?? null,
      nodeId: edge.source,
      nodeKey: nodeById.get(edge.source)?.key ?? edge.source,
      ...arrivalOf(edge),
    }));
  }

  async function callTool(
    tool: GraphNode,
    args: ToolArgs,
    loopValue: JsonValue,
    path: string,
    approval: ToolApproval | null,
  ): Promise<NodeToolResult> {
    if (tool.needsApproval && !approval) {
      throw new Error(`${tool.key} needs a person's approval before it runs.`);
    }
    const known = approval ? decided.get(approval.id) : undefined;
    if (known) return known;
    const result = await runTool(tool, args, loopValue, path, approval);
    if (approval) decided.set(approval.id, result);
    return result;
  }

  async function runTool(
    tool: GraphNode,
    args: ToolArgs,
    loopValue: JsonValue,
    path: string,
    approval: ToolApproval | null,
  ): Promise<NodeToolResult> {
    if (approval?.decision === "rejected") {
      const message = rejectionOf(approval);
      await emit({
        nodeId: tool.id,
        seq: seq++,
        status: "error",
        input: args,
        output: null,
        error: message,
        startedAt: approval.requestedAt,
        finishedAt: approval.decidedAt,
        approval,
      });
      return { output: null, error: message };
    }
    try {
      const { output } = await executeNode(tool, loopValue, path, args, approval);
      return { output, error: null };
    } catch (error) {
      if (isNodeFailure(error)) return { output: null, error: error.message };
      throw error;
    }
  }

  function forgetToolCalls(key: string) {
    const prefix = `${key}/`;
    for (const saved of Object.keys(journal.entries)) {
      if (saved.startsWith(prefix)) delete journal.entries[saved];
    }
    for (const saved of Object.keys(journal.loops)) {
      if (saved.startsWith(prefix)) delete journal.loops[saved];
    }
  }

  async function executeNode(
    node: GraphNode,
    loopValue: JsonValue,
    path: string,
    toolArgs: ToolArgs | null = null,
    approval: ToolApproval | null = null,
    arrivalOf: ArrivalOf = () => notArrived,
  ): Promise<NodeOutcome> {
    throwIfAborted();
    const key = path + node.id;
    const entry = journal.entries[key];
    if (entry) {
      if (isLoopStop(node, runner.definitionOf(node))) stoppedPasses.add(path);
      return replayNode(node, loopValue, key, entry, arrivalOf);
    }
    options.onNodeStart?.(node.id);
    const resumed = resume?.wait.key === key ? resume : null;
    const parked = journal.parked[key];
    const known = resumed?.wait ?? parked ?? journal.loops[key];
    const startedAt = known?.startedAt ?? Date.now();
    const stepSeq = known?.seq ?? seq++;
    const attempts: StepAttempt[] = [...((resumed?.wait ?? parked)?.attempts ?? [])];
    // After a retry wait the node starts a new try, so it is not told it was resumed.
    const ownResume = resumed?.wait.request.kind === "retry" ? null : resumed;
    let input: JsonValue = null;
    const setInput = (value: JsonValue) => {
      input = value;
    };
    const approved = approval ? { approval } : {};
    const tried = () => (attempts.length > 0 ? { attempts } : {});
    const refusedPause =
      resumed?.wait.request.kind === "retry" ? refusedPauseOf(resumed.payload) : null;
    let activeTry: TryLog | null = null;
    try {
      if (parked) throw suspensionOf(parked.request, parked.state);
      const definition = runner.definitionOf(node);
      let toolCalls = 0;
      const tools = createNodeTools({
        graph,
        node,
        definition,
        registry,
        call: (tool, args, decision) => {
          activeTry?.noteAction();
          return callTool(tool, args, loopValue, `${key}/${toolCalls++}/`, decision ?? null);
        },
      });
      // The node kept the results of its earlier tool calls in what it saved, and it numbers the next ones from zero again.
      if (resumed && tools.length > 0) forgetToolCalls(key);
      const pause: NodePause = {
        resumed: ownResume
          ? { payload: ownResume.payload, state: ownResume.wait.state, startedAt }
          : null,
        suspend: (request, state = null) => {
          if (toolArgs && request.kind === "approval") {
            throw new Error(
              `${node.key} cannot ask for approval while another agent uses it as a tool. Ask for approval on ${node.key} instead.`,
            );
          }
          if (toolArgs) {
            throw new Error(`${definition.label} cannot pause while an agent uses it as a tool.`);
          }
          if (!journaling) throw new Error(`${definition.label} cannot pause the run.`);
          throw suspensionOf(request, state);
        },
      };
      const result = isCoreLoop(node, definition)
        ? await runLoop(node, loopValue, setInput, key, { seq: stepSeq, startedAt }, arrivalOf)
        : await withRetries(
            node,
            attempts,
            journaling && !toolArgs,
            refusedPause,
            (nodeSignal, log) => {
              const tryPause =
                activeTry && !definition.resumesOnRetry ? { ...pause, resumed: null } : pause;
              activeTry = log;
              return runner.runDefinition(node, definition, loopValue, setInput, {
                pause: tryPause,
                tools,
                toolArgs,
                nodeSignal,
                observe: log.observe,
                inputs: definition.inputs ? inputsOf(node, arrivalOf) : [],
              });
            },
          );
      const handles = result.handles ?? [defaultHandle];
      if (isLoopStop(node, definition)) stoppedPasses.add(path);
      setNodeOutput(node.key, result.output);
      if (journaling) journal.entries[key] = { output: result.output, handles };
      await emit({
        nodeId: node.id,
        seq: stepSeq,
        status: "success",
        input,
        output: result.output,
        error: null,
        startedAt,
        finishedAt: Date.now(),
        ...approved,
        ...tried(),
      });
      throwIfAborted();
      return { handles, output: result.output, failed: false };
    } catch (error) {
      if (isNodeFailure(error)) throw error;
      if (options.signal?.aborted || error === canceled) throw canceled;
      if (failureAbort.signal.aborted || error === abortedByFailure) throw abortedByFailure;
      if (error === suspended) throw error;
      if (isSuspension(error)) {
        const wait: PendingWait = {
          nodeId: node.id,
          key,
          seq: stepSeq,
          startedAt,
          request: recordedRequest(error.request),
          state: error.state,
          ...tried(),
        };
        // A run waits for one thing at a time. A second node that pauses is kept and pauses again once the first is done.
        if (pending) journal.parked[key] = wait;
        else {
          pending = wait;
          delete journal.parked[key];
        }
        throw suspended;
      }
      const message = redactor.text(messageOf(error));
      const output: JsonValue = node.onError === "stop" ? null : { error: message };
      await emit({
        nodeId: node.id,
        seq: stepSeq,
        status: "error",
        input,
        output,
        error: message,
        startedAt,
        finishedAt: Date.now(),
        ...approved,
        ...tried(),
      });
      if (node.onError === "stop") throw nodeFailure(message, node.id);
      const handles = [node.onError === "errorOutput" ? errorHandle : defaultHandle];
      setNodeOutput(node.key, output);
      if (journaling) journal.entries[key] = { output, handles, failed: true };
      return { handles, output, failed: true };
    } finally {
      options.onNodeEnd?.(node.id);
    }
  }

  function runNode(node: GraphNode, loopValue: JsonValue, path: string, arrivalOf: ArrivalOf) {
    const definition = registry.nodeOf(node.type);
    if (definition && isCoreLoop(node, definition)) {
      return executeNode(node, loopValue, path, null, null, arrivalOf);
    }
    return semaphore.run(() => executeNode(node, loopValue, path, null, null, arrivalOf));
  }

  async function runRegion(
    members: Set<string>,
    entries: Set<string>,
    loopValue: JsonValue,
    path: string,
    outside: ArrivalOf = () => notArrived,
  ): Promise<JsonValue> {
    throwIfAborted();
    const own = ownNodes(members);
    if (own.size === 0) return null;

    const topoOrder = ordered(own);
    const waiting = new Map<string, number>();
    for (const id of own) {
      waiting.set(id, (incoming.get(id) ?? []).filter((edge) => own.has(edge.source)).length);
    }
    const activated = new Set<string>(entries);
    const executed = new Map<string, NodeOutcome>();
    const arrivalOf: ArrivalOf = (edge) => {
      const outcome = executed.get(edge.source);
      if (outcome) return arrivalFrom(outcome, edge);
      return own.has(edge.source) ? notArrived : outside(edge);
    };

    return new Promise<JsonValue>((resolve, reject) => {
      let inFlight = 0;
      let settled = false;
      let failure: unknown = null;
      let paused = false;

      function finishIfIdle() {
        if (settled || inFlight > 0) return;
        settled = true;
        if (options.signal?.aborted) {
          reject(canceled);
          return;
        }
        if (failure !== null) {
          reject(failure);
          return;
        }
        if (failureAbort.signal.aborted) {
          reject(abortedByFailure);
          return;
        }
        if (paused) {
          reject(suspended);
          return;
        }
        let regionOutput: JsonValue = null;
        for (const node of topoOrder) {
          const outcome = executed.get(node.id);
          if (outcome) regionOutput = outcome.output;
        }
        resolve(regionOutput);
      }

      function recordFailure(error: unknown) {
        if (error === canceled || options.signal?.aborted) {
          failure = canceled;
        } else if (error === suspended) {
          paused = true;
        } else if (error === abortedByFailure) {
          if (failure === null) failure = error;
        } else {
          if (failure === null || failure === abortedByFailure) failure = error;
          if (!failureAbort.signal.aborted) failureAbort.abort(error);
        }
      }

      function propagate(nodeId: string, handles: string[]) {
        if (failure !== null || options.signal?.aborted || failureAbort.signal.aborted) return;
        const readyToRun: GraphNode[] = [];
        const toSkip: string[] = [];
        for (const edge of outgoing.get(nodeId) ?? []) {
          if (!own.has(edge.target)) continue;
          if (handles.includes(edge.sourceHandle)) activated.add(edge.target);
          const left = (waiting.get(edge.target) ?? 0) - 1;
          waiting.set(edge.target, left);
          if (left === 0) {
            if (activated.has(edge.target)) readyToRun.push(nodeById.get(edge.target)!);
            else toSkip.push(edge.target);
          }
        }
        for (const skippedId of toSkip) propagate(skippedId, []);
        readyToRun.sort(compareNodes);
        for (const next of readyToRun) launch(next);
      }

      function launch(node: GraphNode) {
        if (failure !== null || options.signal?.aborted || failureAbort.signal.aborted) return;
        inFlight++;
        void (async () => {
          try {
            const outcome = await runNode(node, loopValue, path, arrivalOf);
            executed.set(node.id, outcome);
            propagate(node.id, outcome.handles);
          } catch (error) {
            recordFailure(error);
          } finally {
            inFlight--;
            finishIfIdle();
          }
        })();
      }

      const initialReady: GraphNode[] = [];
      const initialSkipped: string[] = [];
      for (const id of own) {
        if (waiting.get(id) !== 0) continue;
        if (activated.has(id)) initialReady.push(nodeById.get(id)!);
        else initialSkipped.push(id);
      }
      for (const skippedId of initialSkipped) propagate(skippedId, []);
      initialReady.sort(compareNodes);
      for (const node of initialReady) launch(node);
      finishIfIdle();
    });
  }

  try {
    const output = await runRegion(reach([trigger.id]), new Set([trigger.id]), null, "");
    return { status: "success", output, error: null };
  } catch (error) {
    if (error === canceled || options.signal?.aborted) {
      return { status: "canceled", output: lastOutput, error: null };
    }
    const wait = pending as PendingWait | null;
    if (error === suspended && wait) {
      return {
        status: "waiting",
        output: lastOutput,
        error: null,
        journal: { ...journal, recorded, seq },
        wait,
      };
    }
    const resolved = error === abortedByFailure ? failureAbort.signal.reason : error;
    if (isNodeFailure(resolved)) return failed(resolved.message, resolved.nodeId, lastOutput);
    return failed(redactor.text(messageOf(resolved)), null, lastOutput);
  } finally {
    disposeSignal();
    await runner.dispose();
  }
}

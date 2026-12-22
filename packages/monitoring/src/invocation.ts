import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

import * as Effect from 'effect/Effect';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

/**
 * Invocation identity for runtime terminations. When Cloudflare ends an
 * invocation for memory, CPU or wall time, no application code runs, and the
 * platform records neither the isolate nor what else it was running. What the
 * invocation logged before it ended is kept with it, so entry points record
 * their operation and work item up front, and every record carries an isolate
 * ID that joins the invocations one isolate ran together.
 */

/** How the runtime entered this invocation. */
export type InvocationTrigger = 'fetch' | 'rpc' | 'queue' | 'scheduled' | 'alarm' | 'workflow' | 'workflow_step';

/** What an entry point knows when an invocation starts. Never payload, user or provider values. */
export type InvocationMarker = Readonly<{
  trigger: InvocationTrigger;
  /** The owner's fixed operation name, or a Workflow step's name. */
  operation: string;
  /** Query-free request path of a fetch invocation. */
  path?: string;
  /** Durable application work item: publication, validation run, Agent attempt, Queue message. */
  workItemId?: string;
  /** Provider execution, such as a Workflow instance. */
  executionId?: string;
  /** 1-based step or delivery attempt. */
  attempt?: number;
  /** How many units of work the invocation was handed, such as Queue messages. */
  size?: number;
}>;

/** Another invocation the same isolate was running, as an invocation record names it. */
export type CoResidentInvocation = Readonly<{
  sequence: number;
  trigger: InvocationTrigger;
  operation: string;
  path?: string;
  workItemId?: string;
  executionId?: string;
  /** The innermost application operation it was running. */
  activeOperation?: string;
  ageMs: number;
}>;

export type InvocationFacts = Readonly<{
  /** Random per isolate; absent only when the runtime had no random source. */
  isolateId?: string;
  /** Since this isolate first entered an observed invocation. */
  isolateAgeMs: number;
  /** The order in which this isolate entered the current invocation, from 1. */
  sequence?: number;
  trigger?: InvocationTrigger;
  operation?: string;
  path?: string;
  workItemId?: string;
  executionId?: string;
  attempt?: number;
  size?: number;
  /** Application operations running in the current invocation, innermost last. */
  activeOperations?: readonly string[];
  /** Other invocations in flight in this isolate, most recently started first. */
  coResident: readonly CoResidentInvocation[];
  /** In-flight invocations beyond the listed ones. */
  coResidentOmitted?: number;
}>;

export type RunInvocationOptions = Readonly<{
  /**
   * Write the start record. Background entry points announce: they are few, and
   * their invocation records name neither their step nor their work item.
   * Fetch invocations do not: Workers Logs records their URL, and one log per
   * request would roughly double the Worker's log volume.
   */
  announce?: boolean;
  /** When the invocation started, in epoch milliseconds; the runtime's clock by default. */
  now?: number;
}>;

/**
 * The start record's `event`. Its `invocation` field has the same shape as a
 * failure record's, so `invocation.isolateId` finds both.
 */
export const INVOCATION_START_EVENT = 'daoyuan.invocation.start';

const LABEL_LENGTH = 200;
const MAX_ACTIVE_OPERATIONS = 16;
const MAX_LISTED_OPERATIONS = 4;
const MAX_CO_RESIDENT = 8;
const MAX_TRACKED_INVOCATIONS = 256;
const MINUTE_MS = 60 * 1_000;
// A canceled invocation never runs its cleanup: a fetch whose client went
// away, or a Workflow run the runtime abandoned between steps. Its entry is
// dropped once it has run longer than its trigger's invocations do. A fetch
// is listed only until its Response is returned; Queue deliveries, Cron
// passes and alarms end within 15 minutes; Workflow runs and steps get the
// longest observed step with room to spare.
const STALE_AFTER_MS: Readonly<Record<InvocationTrigger, number>> = {
  fetch: 5 * MINUTE_MS,
  rpc: 15 * MINUTE_MS,
  queue: 15 * MINUTE_MS,
  scheduled: 15 * MINUTE_MS,
  alarm: 15 * MINUTE_MS,
  workflow: 30 * MINUTE_MS,
  workflow_step: 30 * MINUTE_MS,
};

type Invocation = {
  readonly sequence: number;
  readonly marker: InvocationMarker;
  readonly startedAt: number;
  readonly operations: string[];
};

type IsolateState = {
  isolateId: string | null | undefined;
  firstSeenAt: number | undefined;
  sequence: number;
  readonly active: Map<number, Invocation>;
  readonly current: AsyncLocalStorage<Invocation>;
};

// Bundles may hold several copies of this module; the isolate has one state.
const stateSymbol = Symbol.for('daoyuan.monitoring.invocation');
type StateGlobal = typeof globalThis & { [stateSymbol]?: IsolateState };

function isolateState(): IsolateState {
  return (globalThis as StateGlobal)[stateSymbol] ??= {
    isolateId: undefined,
    firstSeenAt: undefined,
    sequence: 0,
    active: new Map(),
    current: new AsyncLocalStorage(),
  };
}

/** Workers forbid random values in global scope, so the ID is made on first use inside a handler. */
function isolateId(state: IsolateState): string | null {
  if (state.isolateId !== undefined) return state.isolateId;
  try {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    state.isolateId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    // Retried by the next invocation.
    return null;
  }
  return state.isolateId;
}

function label(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const line = value.replace(/[\u0000-\u001f\u007f]+/gu, ' ').trim();
  if (line.length === 0) return undefined;
  return line.length <= LABEL_LENGTH ? line : `${line.slice(0, LABEL_LENGTH)}…`;
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function normalizeMarker(marker: InvocationMarker): InvocationMarker {
  const path = label(marker.path);
  const workItemId = label(marker.workItemId);
  const executionId = label(marker.executionId);
  const attempt = count(marker.attempt);
  const size = count(marker.size);
  return {
    trigger: marker.trigger,
    operation: label(marker.operation) ?? 'unnamed',
    ...(path === undefined ? {} : { path }),
    ...(workItemId === undefined ? {} : { workItemId }),
    ...(executionId === undefined ? {} : { executionId }),
    ...(attempt === undefined ? {} : { attempt }),
    ...(size === undefined ? {} : { size }),
  };
}

function isStale(invocation: Invocation, now: number): boolean {
  return now - invocation.startedAt > STALE_AFTER_MS[invocation.marker.trigger];
}

function prune(state: IsolateState, now: number): void {
  for (const [sequence, invocation] of state.active) {
    if (isStale(invocation, now)) state.active.delete(sequence);
  }
  // Map order is start order, so the cap drops the longest-running first.
  for (const sequence of state.active.keys()) {
    if (state.active.size < MAX_TRACKED_INVOCATIONS) break;
    state.active.delete(sequence);
  }
}

function coResident(state: IsolateState, current: Invocation | undefined, now: number) {
  const others: CoResidentInvocation[] = [];
  let omitted = 0;
  // Most recently started first: an entry a canceled invocation left behind
  // is the oldest, and must not crowd out the invocations running alongside.
  for (const invocation of Array.from(state.active.values()).reverse()) {
    if (invocation === current || isStale(invocation, now)) continue;
    if (others.length >= MAX_CO_RESIDENT) {
      omitted += 1;
      continue;
    }
    const { trigger, operation, path, workItemId, executionId } = invocation.marker;
    const activeOperation = invocation.operations.at(-1);
    others.push({
      sequence: invocation.sequence,
      trigger,
      operation,
      ...(path === undefined ? {} : { path }),
      ...(workItemId === undefined ? {} : { workItemId }),
      ...(executionId === undefined ? {} : { executionId }),
      ...(activeOperation === undefined ? {} : { activeOperation }),
      ageMs: Math.max(0, now - invocation.startedAt),
    });
  }
  return { others, omitted };
}

function facts(state: IsolateState, current: Invocation | undefined, now: number): InvocationFacts {
  const id = isolateId(state);
  state.firstSeenAt ??= now;
  const { others, omitted } = coResident(state, current, now);
  const operations = current?.operations.slice(-MAX_LISTED_OPERATIONS);
  return {
    ...(id === null ? {} : { isolateId: id }),
    isolateAgeMs: Math.max(0, now - state.firstSeenAt),
    ...(current === undefined ? {} : { sequence: current.sequence, ...current.marker }),
    ...(operations === undefined || operations.length === 0 ? {} : { activeOperations: operations }),
    coResident: others,
    ...(omitted === 0 ? {} : { coResidentOmitted: omitted }),
  };
}

/**
 * The isolate and the current invocation, with the other invocations this
 * isolate is running. Failure records carry it, so a deadline missed while
 * another request held the CPU names that request.
 */
export function readInvocationFacts(now: number = Date.now()): InvocationFacts {
  try {
    const state = isolateState();
    return facts(state, state.current.getStore(), now);
  } catch {
    return { isolateAgeMs: 0, coResident: [] };
  }
}

/**
 * Runs one invocation of an entry point. It is listed as in flight in this
 * isolate until `run` settles; a fetch invocation settles when its Response is
 * returned, before a streamed body ends. An announced invocation first logs
 * `daoyuan.invocation.start`, which stays in the invocation's Workers Logs even
 * when the runtime ends it.
 */
export function runInvocation<Result>(
  marker: InvocationMarker,
  run: () => Result | Promise<Result>,
  options: RunInvocationOptions = {},
): Promise<Result> {
  return runPromise(portStep(() => observeInvocation(marker, run, options)));
}

/**
 * `runInvocation` that returns what `run` returns: a synchronous result stays
 * synchronous, so wrapping a synchronous Durable Object method keeps its
 * signature, and a promise ends the invocation when it settles.
 */
export function observeInvocation<Result>(
  marker: InvocationMarker,
  run: () => Result,
  options: RunInvocationOptions = {},
): Result {
  let state: IsolateState;
  let invocation: Invocation;
  try {
    state = isolateState();
    const startedAt = options.now ?? Date.now();
    state.firstSeenAt ??= startedAt;
    prune(state, startedAt);
    state.sequence += 1;
    invocation = { sequence: state.sequence, marker: normalizeMarker(marker), startedAt, operations: [] };
    state.active.set(invocation.sequence, invocation);
  } catch {
    // Observation never prevents the invocation.
    return run();
  }
  const end = () => {
    state.active.delete(invocation.sequence);
  };
  if (options.announce === true) {
    try {
      console.log(JSON.stringify({ event: INVOCATION_START_EVENT, invocation: facts(state, invocation, invocation.startedAt) }));
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The start record is itself the log write; a failed console write has no other channel, and observation must never stop the invocation.
    } catch {}
  }
  let result: Result;
  try {
    result = state.current.run(invocation, run);
  } catch (error) {
    end();
    throw error;
  }
  if (!isThenable(result)) {
    end();
    return result;
  }
  return runPromise(awaitPort(result).pipe(Effect.ensuring(Effect.sync(end)))) as Result;
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (typeof value === 'object' || typeof value === 'function')
    && value !== null
    && typeof (value as { then?: unknown }).then === 'function';
}

/**
 * Lists an application operation as running in the current invocation until
 * it settles. Outside an observed invocation it only runs the operation.
 */
/**
 * Lists `operation` as running in the current invocation until the returned
 * function is called: the manual form of `runInvocationOperation`, for work
 * that is not one callback, such as an Effect phase.
 */
export function enterInvocationOperation(operation: string): () => void {
  let operations: string[] | undefined;
  let name: string | undefined;
  try {
    operations = isolateState().current.getStore()?.operations;
    name = label(operation);
    if (operations === undefined || name === undefined || operations.length >= MAX_ACTIVE_OPERATIONS) return () => undefined;
    operations.push(name);
  } catch {
    return () => undefined;
  }
  let left = false;
  return () => {
    if (left) return;
    left = true;
    const index = operations.lastIndexOf(name);
    if (index >= 0) operations.splice(index, 1);
  };
}

export function runInvocationOperation<Result>(
  operation: string,
  run: () => Promise<Result>,
): Promise<Result> {
  return runPromise(Effect.acquireUseRelease(
    Effect.sync(() => enterInvocationOperation(operation)),
    () => portStep(run),
    (leave) => Effect.sync(leave),
  ));
}

/**
 * Wraps a Workflow step callback as its own announced invocation. The runtime
 * calls a step callback over RPC, outside the async context of the `run` that
 * declared it, so the step must bind its identity itself. The attempt comes
 * from the step context when the runtime passes one.
 */
export function markWorkflowStep<Args extends unknown[], Result>(
  marker: Omit<InvocationMarker, 'trigger' | 'attempt'>,
  callback: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result> {
  return (...args: Args) => {
    const [context] = args;
    const attempt = typeof context === 'object' && context !== null
      ? count((context as { attempt?: unknown }).attempt)
      : undefined;
    return runInvocation(
      { ...marker, trigger: 'workflow_step', ...(attempt === undefined ? {} : { attempt }) },
      () => callback(...args),
      { announce: true },
    );
  };
}

type StepRetries = Readonly<{ retries?: Readonly<{ limit?: unknown }> }>;

/**
 * Whether a failed Workflow step attempt was the step's last, by the rule the
 * runtime and the Sentry SDK follow: it throws a `NonRetryableError`, or no
 * retry is left. Undefined when the runtime gave neither fact.
 */
export function isLastStepAttempt(error: unknown, context: unknown, policy: unknown): boolean | undefined {
  if (error instanceof Error && (error.name === 'NonRetryableError' || error.message.startsWith('NonRetryableError'))) {
    return true;
  }
  const { attempt, config } = (context ?? {}) as Readonly<{ attempt?: unknown; config?: StepRetries }>;
  const limit = config?.retries?.limit ?? (policy as StepRetries | undefined)?.retries?.limit;
  return typeof attempt === 'number' && typeof limit === 'number' ? attempt > limit : undefined;
}

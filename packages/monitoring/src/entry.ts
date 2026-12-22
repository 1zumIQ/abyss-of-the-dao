import 'server-only';

import { AsyncLocalStorage } from 'node:async_hooks';

import * as Effect from 'effect/Effect';

import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  isLastStepAttempt,
  observeInvocation,
  runInvocation,
  type InvocationMarker,
  type InvocationTrigger,
} from '@daoyuan/monitoring/invocation';
import { shareFailureRecord } from '@daoyuan/monitoring/recorded-failures';

/**
 * Structural observation of a Worker's entry points. Each app wraps every
 * entry it exports (the default handler, Workflows, Durable Objects, Agents
 * and RPC entrypoints) through one wrapper per entry kind, which installs the
 * app's failure reporter, runs the invocation record (`runInvocation`) and,
 * in the app, applies Sentry. The wrapper marks what it returns, so a test can
 * enumerate a Worker's exports and fail on one that bypassed it.
 */

export type ObservedEntryKind = 'worker' | 'workflow' | 'durable_object' | 'agent' | 'entrypoint';

export type ObservedEntry = Readonly<{
  kind: ObservedEntryKind;
  /** The exported name. */
  name: string;
  /** Whether the app applied its Sentry instrumentation. */
  sentry: boolean;
}>;

const observedSymbol = Symbol.for('daoyuan.monitoring.observed-entries');
type ObservedGlobal = typeof globalThis & { [observedSymbol]?: WeakMap<object, ObservedEntry> };

function observedEntries(): WeakMap<object, ObservedEntry> {
  return (globalThis as ObservedGlobal)[observedSymbol] ??= new WeakMap();
}

/**
 * Marks the exact value an app exports as observed. The mark belongs to that
 * value, not to the class it wraps, so the unwrapped class stays unmarked.
 */
export function markObservedEntry<Value extends object>(value: Value, entry: ObservedEntry): Value {
  observedEntries().set(value, Object.freeze({ ...entry }));
  return value;
}

/** How an exported value was observed, or undefined when it bypassed the wrappers. */
export function readObservedEntry(value: unknown): ObservedEntry | undefined {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
    ? observedEntries().get(value)
    : undefined;
}

const returnedSymbol = Symbol.for('daoyuan.monitoring.returned-to-caller');
type ReturnedGlobal = typeof globalThis & { [returnedSymbol]?: WeakSet<object> };

function returnedFailures(): WeakSet<object> {
  return (globalThis as ReturnedGlobal)[returnedSymbol] ??= new WeakSet();
}

function markReturnedToCaller(error: unknown): void {
  if ((typeof error === 'object' && error !== null) || typeof error === 'function') returnedFailures().add(error);
}

/**
 * Whether `error` is the failure of an RPC entrypoint method or fetch, or of
 * a Durable Object RPC method, which goes back to the caller that owns the
 * operation and reports it. The app's Sentry options for its entrypoints and
 * objects drop the event the SDK captures for it, so the failure is not a
 * second, unrecorded Sentry event; the caller receives a copy, which no
 * identity check could match.
 */
export function isReturnedToCaller(error: unknown): boolean {
  return ((typeof error === 'object' && error !== null) || typeof error === 'function')
    && returnedFailures().has(error);
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return ((typeof value === 'object' && value !== null) || typeof value === 'function')
    && typeof (value as { then?: unknown }).then === 'function';
}

/** Marks what `run` throws or rejects with as returned to the caller; a synchronous result stays synchronous. */
function returningFailures(run: () => unknown): unknown {
  let result: unknown;
  try {
    result = run();
  } catch (error) {
    markReturnedToCaller(error);
    throw error;
  }
  return isThenable(result)
    ? runPromise(awaitPort(result).pipe(Effect.tapError((error) => Effect.sync(() => markReturnedToCaller(error)))))
    : result;
}

/** What an app supplies to every wrapper. */
export type EntryObservation = Readonly<{
  /** Installs the app's failure reporter; called on every invocation, so it must be idempotent. */
  install: () => void;
  /**
   * Reports a failure no caller will see: a Cron pass, a Queue batch, an alarm
   * or a Workflow run that threw. It never throws, and skips an error already
   * recorded.
   */
  reportUncaught: (error: unknown, marker: InvocationMarker) => void;
  /** Reports a Workflow step attempt that failed, unless the step recorded the error itself. It never throws. */
  reportStepFailure?: (error: unknown, marker: InvocationMarker, attempt: WorkflowStepAttempt) => void;
}>;

export type WorkflowStepAttempt = Readonly<{
  /** The step's name as its Workflow gave it. */
  step: string;
  /** Whether the runtime will not try the step again; undefined when it did not say. */
  terminal: boolean | undefined;
}>;

type Marker = Omit<InvocationMarker, 'trigger'>;

function requestPath(request: Request): string | undefined {
  try {
    return new URL(request.url).pathname;
  } catch {
    return undefined;
  }
}

function reportingUncaught<Result>(
  observation: EntryObservation,
  marker: InvocationMarker,
  run: () => Result | Promise<Result>,
): Promise<Result> {
  return runPromise(portStep(run).pipe(Effect.tapError((error) => Effect.sync(() => {
    try {
      observation.reportUncaught(error, marker);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Reporting never replaces the failure the runtime receives.
    } catch {}
  }))));
}

type ScheduledControllerLike = Readonly<{ cron: string }>;
type QueueBatchLike = Readonly<{ queue: string; messages: readonly Readonly<{ id: string }>[] }>;

/**
 * A Worker's default export: the handlers the runtime calls, typed by the
 * app's own Workers types. The wrapper reads only the request URL, the Cron
 * expression, the queue name and the message IDs.
 */
export type WorkerHandlerShape = {
  fetch?: (request: never, ...rest: never[]) => unknown;
  scheduled?: (controller: never, ...rest: never[]) => unknown;
  queue?: (batch: never, ...rest: never[]) => unknown;
};

type Handlers = {
  fetch: (request: Request, ...rest: unknown[]) => unknown;
  scheduled: (controller: ScheduledControllerLike, ...rest: unknown[]) => unknown;
  queue: (batch: QueueBatchLike, ...rest: unknown[]) => unknown;
};

export type WorkerHandlerMarkers<Handler extends WorkerHandlerShape> = Readonly<{
  /** The fixed operation of a Cron pass, from its trigger. */
  scheduled?: (controller: Parameters<NonNullable<Handler['scheduled']>>[0]) => Marker;
}>;

/**
 * Observes a Worker's default handler. A fetch is listed as in flight without
 * a start record (Workers Logs has its URL); a Cron pass and a Queue batch
 * announce themselves and report what they throw.
 */
export function observeWorkerHandler<Handler extends WorkerHandlerShape>(
  handler: Handler,
  observation: EntryObservation,
  markers: WorkerHandlerMarkers<Handler> = {},
): Handler {
  const { fetch, scheduled, queue } = handler as Partial<Handlers>;
  const observed: Partial<Handlers> = { ...handler } as Partial<Handlers>;
  if (fetch !== undefined) {
    observed.fetch = (request, ...rest) => {
      const path = requestPath(request);
      return runInvocation(
        { trigger: 'fetch', operation: 'handle_request', ...(path === undefined ? {} : { path }) },
        () => {
          observation.install();
          return fetch(request, ...rest);
        },
      );
    };
  }
  if (scheduled !== undefined) {
    observed.scheduled = (controller, ...rest) => {
      const marker: InvocationMarker = {
        trigger: 'scheduled',
        ...(markers.scheduled?.(controller as Parameters<NonNullable<Handler['scheduled']>>[0]) ?? { operation: 'scheduled' }),
      };
      return runInvocation(marker, () => {
        observation.install();
        return reportingUncaught(observation, marker, () => scheduled(controller, ...rest));
      }, { announce: true });
    };
  }
  if (queue !== undefined) {
    observed.queue = (batch, ...rest) => {
      const marker: InvocationMarker = {
        trigger: 'queue',
        operation: batch.queue,
        ...(batch.messages.length === 1 ? { workItemId: batch.messages[0]!.id } : {}),
        size: batch.messages.length,
      };
      return runInvocation(marker, () => {
        observation.install();
        return reportingUncaught(observation, marker, () => queue(batch, ...rest));
      }, { announce: true });
    };
  }
  return observed as unknown as Handler;
}

type Constructor<Instance = object> = abstract new (...args: never[]) => Instance;
/** The class a wrapper extends: its constructor arguments pass through untouched. */
type Extendable<Instance = object> = new (...args: unknown[]) => Instance;
type WorkflowEventLike = Readonly<{ instanceId: string; payload?: unknown }>;
type WorkflowInstance = { run(event: never, step: never): Promise<unknown> };

function keepName<Value extends object>(value: Value, name: string): Value {
  Object.defineProperty(value, 'name', { value: name, configurable: true });
  return value;
}

type StepCallback = (...args: unknown[]) => unknown;

/**
 * Reports each failed attempt of the run's steps where it is thrown, with its
 * original error, before the Sentry SDK's own instrumentation sees it. The
 * step then rejects with a copy, which shares that record, so a run that
 * reports or rethrows it does not record the failure twice. `do` is replaced
 * on the step object itself: the Agents SDK's own steps call it there.
 */
function observeWorkflowSteps(
  step: unknown,
  report: (error: unknown, attempt: WorkflowStepAttempt & Readonly<{ attempt?: number }>) => void,
): void {
  if (typeof step !== 'object' || step === null) return;
  const run = (step as { do?: unknown }).do;
  if (typeof run !== 'function') return;
  const observed = (...args: unknown[]): Promise<unknown> => {
    const position = typeof args[1] === 'function' ? 1 : 2;
    const callback = args[position] as StepCallback | undefined;
    if (typeof callback !== 'function') return Reflect.apply(run, step, args) as Promise<unknown>;
    const policy = position === 1 ? undefined : args[1];
    let thrown: unknown;
    const attempted: StepCallback = (...callbackArgs) => runPromise(portStep(() => {
      // The runtime can end an attempt itself, as a timeout does: that failure is not the last one thrown.
      thrown = undefined;
      return Promise.resolve(callback(...callbackArgs));
    }).pipe(Effect.tapError((error) => Effect.sync(() => {
      thrown = error;
      const [context] = callbackArgs;
      const attempt = (context as Readonly<{ attempt?: unknown }> | undefined)?.attempt;
      report(error, {
        step: String(args[0]),
        terminal: isLastStepAttempt(error, context, policy),
        ...(typeof attempt === 'number' ? { attempt } : {}),
      });
    }))));
    return runPromise(portStep(
      () => Reflect.apply(run, step, args.map((arg, index) => (index === position ? attempted : arg))) as Promise<unknown>,
    ).pipe(Effect.tapError((error) => Effect.sync(() => shareFailureRecord(thrown, error)))));
  };
  Reflect.defineProperty(step, 'do', { value: observed, configurable: true, writable: true });
}

/**
 * Observes a Workflow class: each replay of `run` installs the reporter and is
 * an announced invocation of its own, which a runtime termination may end.
 * The returned class declares `run` itself, which the Agents SDK requires of
 * the class it wraps. Steps bind their own identity with `markWorkflowStep`.
 * A Workflow reports the failures it can name where it observes them; the
 * wrapper reports the rest, so none reaches Sentry only as the SDK's capture.
 */
export function observeWorkflowClass<Base extends Constructor<WorkflowInstance>>(
  WorkflowClass: Base,
  options: Readonly<{
    operation: string;
    observation: EntryObservation;
    /** Correlation facts from the event, such as the work item its payload names. */
    identify?: (event: WorkflowEventLike) => Omit<Marker, 'operation'>;
  }>,
): Base {
  const { operation, observation, identify } = options;
  const Parent = WorkflowClass as unknown as Extendable<{ run(event: unknown, step: unknown): Promise<unknown> }>;
  class ObservedWorkflow extends Parent {
    override run(event: unknown, step: unknown): Promise<unknown> {
      const workflowEvent = event as WorkflowEventLike;
      let identity: Omit<Marker, 'operation'> = {};
      try {
        identity = identify?.(workflowEvent) ?? {};
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- An unreadable payload is the run's own failure to report.
      } catch {}
      const marker: InvocationMarker = {
        trigger: 'workflow', operation, executionId: workflowEvent.instanceId, ...identity,
      };
      return runInvocation(marker, () => {
        observation.install();
        const { reportStepFailure } = observation;
        if (reportStepFailure !== undefined) {
          observeWorkflowSteps(step, (error, { attempt, ...failed }) => reportStepFailure(error, {
            ...marker, trigger: 'workflow_step', ...(attempt === undefined ? {} : { attempt }),
          }, failed));
        }
        return reportingUncaught(observation, marker, () => super.run(event, step));
      }, { announce: true });
    }
  }
  return keepName(ObservedWorkflow, WorkflowClass.name) as unknown as Base;
}

/** Methods the runtime calls for their own event, rather than a caller over RPC. */
const RUNTIME_HANDLERS: Readonly<Record<string, InvocationTrigger>> = {
  alarm: 'alarm',
  fetch: 'fetch',
};

/** Prototype methods from the class up to the platform base, which a caller reaches over RPC. */
function entryMethods(prototype: object, platformPrototype: object): readonly string[] {
  const names = new Set<string>();
  for (
    let current: object | null = prototype;
    current !== null && current !== platformPrototype && current !== Object.prototype;
    current = Object.getPrototypeOf(current) as object | null
  ) {
    for (const name of Object.getOwnPropertyNames(current)) {
      const descriptor = Object.getOwnPropertyDescriptor(current, name);
      if (name !== 'constructor' && descriptor !== undefined && typeof descriptor.value === 'function') {
        names.add(name);
      }
    }
  }
  return [...names];
}

/** The instance whose entry method is running, so its calls to its own methods are not new invocations. */
const activeEntry = new AsyncLocalStorage<object>();

/** The Durable Object's name, when it was addressed by one: its work item. */
function objectName(instance: object): string | undefined {
  const name: unknown = (instance as { ctx?: { id?: { name?: unknown } } }).ctx?.id?.name;
  return typeof name === 'string' ? name : undefined;
}

export type ObservedObjectOptions = Readonly<{
  kind: 'durable_object' | 'entrypoint';
  /** Snake-case label; a method's operation is `<label>.<method>` unless `operations` names it. */
  label: string;
  /** `DurableObject` or `WorkerEntrypoint` from `cloudflare:workers`: its own methods are the platform's. */
  platformBase: Constructor;
  observation: EntryObservation;
  operations?: Readonly<Record<string, string>>;
  /**
   * Correlation facts a method's arguments carry, such as the step and work
   * item of a Workflow step call. Only bounded labels, never payload values.
   */
  identify?: Readonly<Record<string, (args: readonly unknown[]) => Partial<InvocationMarker>>>;
  /** RPC methods whose invocation writes a start record; an alarm always does. */
  announce?: readonly string[];
}>;

/**
 * Observes a Durable Object or RPC entrypoint class. Constructing it installs
 * the reporter; every method its classes declare, and `alarm` and `fetch`,
 * runs as an invocation: an alarm announces itself and reports what it
 * throws, an RPC method's failure goes back to its caller, which reports it
 * (marked `isReturnedToCaller`, as is an entrypoint's fetch failure). A
 * method the object calls on itself runs inside the current invocation, and
 * a synchronous method stays synchronous.
 */
export function observeObjectClass<Base extends Constructor>(
  ObjectClass: Base,
  options: ObservedObjectOptions,
): Base {
  const { label, platformBase, observation, operations = {}, identify = {}, announce = [] } = options;
  const Parent = ObjectClass as unknown as Extendable;
  class ObservedObject extends Parent {
    constructor(...args: unknown[]) {
      observation.install();
      super(...args);
    }
  }
  for (const method of entryMethods(ObjectClass.prototype as object, platformBase.prototype as object)) {
    const original = (ObjectClass.prototype as Record<string, (...args: unknown[]) => unknown>)[method]!;
    const trigger = RUNTIME_HANDLERS[method] ?? 'rpc';
    const observed = function (this: object, ...args: unknown[]): unknown {
      if (activeEntry.getStore() === this) return Reflect.apply(original, this, args);
      const path = trigger === 'fetch' && args[0] instanceof Request ? requestPath(args[0]) : undefined;
      const workItemId = options.kind === 'durable_object' ? objectName(this) : undefined;
      let identity: Partial<InvocationMarker> = {};
      try {
        identity = identify[method]?.(args) ?? {};
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Arguments the method rejects are its own failure to report.
      } catch {}
      const marker: InvocationMarker = {
        trigger,
        operation: operations[method] ?? `${label}.${method}`,
        ...(path === undefined ? {} : { path }),
        ...(workItemId === undefined ? {} : { workItemId }),
        ...identity,
      };
      const invoke = () => activeEntry.run(this, () => observeInvocation(marker, () => {
        observation.install();
        return marker.trigger === 'alarm'
          ? reportingUncaught(observation, marker, () => Reflect.apply(original, this, args))
          : Reflect.apply(original, this, args);
      }, { announce: marker.trigger === 'alarm' || announce.includes(method) }));
      // Sentry captures what an object's RPC method throws (SDK 11 wraps them all), so it is marked too.
      return options.kind === 'entrypoint' || trigger === 'rpc' ? returningFailures(invoke) : invoke();
    };
    Object.defineProperty(ObservedObject.prototype, method, {
      value: keepName(observed, method),
      writable: true,
      configurable: true,
    });
  }
  return keepName(ObservedObject, ObjectClass.name) as unknown as Base;
}

/**
 * Observes an Agent class without touching its prototype chain: the Agents
 * SDK reads the most derived prototype (its own methods, the class name it
 * routes by), so a subclass would change its behavior. Constructing it
 * installs the reporter, which every RPC method then finds; its alarm, which
 * runs the Agent's queued jobs, is an announced invocation that reports what
 * it throws, named by the attempt the Agent is addressed by.
 */
export function observeAgentClass<Base extends Constructor>(
  AgentClass: Base,
  options: Readonly<{ alarmOperation: string; observation: EntryObservation }>,
): Base {
  const { alarmOperation, observation } = options;
  return new Proxy(AgentClass, {
    construct(target, args, newTarget) {
      observation.install();
      const instance = Reflect.construct(target, args, newTarget) as object & { alarm?: unknown };
      const alarm = instance.alarm;
      if (typeof alarm === 'function') {
        Object.defineProperty(instance, 'alarm', {
          value: keepName(function (this: unknown, ...alarmArgs: unknown[]) {
            const workItemId = objectName(instance);
            const marker: InvocationMarker = {
              trigger: 'alarm',
              operation: alarmOperation,
              ...(workItemId === undefined ? {} : { workItemId }),
            };
            return runInvocation(marker, () => {
              observation.install();
              return reportingUncaught(observation, marker, (): unknown => Reflect.apply(alarm, instance, alarmArgs));
            }, { announce: true });
          }, 'alarm'),
          writable: true,
          configurable: true,
        });
      }
      return instance;
    },
  });
}

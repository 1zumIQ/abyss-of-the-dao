import 'server-only';

import * as Effect from 'effect/Effect';

import { readFailureSpans } from '@daoyuan/effect-kit/failure-spans';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { readInvocationFacts, type InvocationFacts } from '@daoyuan/monitoring/invocation';
import { parameterizedQueryMessage, redactUrlQueries } from '@daoyuan/monitoring/redaction';
import { isFrameworkControlFlow, traceOperation } from '@daoyuan/monitoring/tracing';

export type FailurePhase = Readonly<{ phase: string; durationMs: number }>;

type RecordedPhase = Readonly<{ diagnostic: FailurePhase; origin: object }>;
const phaseSymbol = Symbol.for('daoyuan.monitoring.failure-phase');
type PhaseGlobal = typeof globalThis & { [phaseSymbol]?: WeakMap<object, RecordedPhase> };

function phases(): WeakMap<object, RecordedPhase> {
  return (globalThis as PhaseGlobal)[phaseSymbol] ??= new WeakMap();
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** The error and the causes its report covers. */
function errorChain(error: unknown): readonly object[] {
  const chain: object[] = [];
  let current = error;
  while (isObject(current) && chain.length <= REPORTED_FAILURE_LIMITS.causes && !chain.includes(current)) {
    chain.push(current);
    try {
      const property = Object.getOwnPropertyDescriptor(current, 'cause');
      current = property !== undefined && 'value' in property ? property.value : undefined;
    } catch {
      break;
    }
  }
  return chain;
}

function recordedPhase(error: unknown): RecordedPhase | undefined {
  const metadata = phases();
  for (const cause of errorChain(error)) {
    const recorded = metadata.get(cause);
    if (recorded !== undefined) return recorded;
  }
}

/** The caller-owned phase and elapsed time of the first/deepest failed operation. */
export function readFailurePhase(error: unknown): FailurePhase | undefined {
  return recordedPhase(error)?.diagnostic;
}

/**
 * The deepest known stage of a failure: the phase its owner recorded with
 * `runFailurePhase`, or else the innermost Effect span it left Effect with
 * (`Effect.fn('<owner>.<operation>')`). Undefined when neither is known.
 */
export function readFailureStage(error: unknown): string | undefined {
  const phase = readFailurePhase(error)?.phase;
  if (phase !== undefined) return phase;
  for (const cause of errorChain(error)) {
    const spans = readFailureSpans(cause);
    if (spans.length > 0) return spans[0];
  }
  return undefined;
}

/**
 * The operation an Effect failure ran under: the outermost span it left
 * Effect with. An owner that names its operation passes that instead.
 */
export function readFailureOperation(error: unknown): string | undefined {
  for (const cause of errorChain(error)) {
    const spans = readFailureSpans(cause);
    if (spans.length > 0) return spans.at(-1);
  }
  return undefined;
}

/**
 * Whether a failure was declared in an Effect's error channel (`failure`) or
 * was not (`defect`: a thrown exception, an unmapped rejection, `Effect.die`).
 * Only failures that left Effect through the reporting bridge carry it.
 */
export type FailureKind = 'failure' | 'defect';

type RecordedRun = Readonly<{ kind: FailureKind; related: readonly unknown[] }>;
const runSymbol = Symbol.for('daoyuan.monitoring.failure-run');
type RunGlobal = typeof globalThis & { [runSymbol]?: WeakMap<object, RecordedRun> };

function runs(): WeakMap<object, RecordedRun> {
  return (globalThis as RunGlobal)[runSymbol] ??= new WeakMap();
}

/**
 * Keeps what an Effect run knew about the failure it raised: whether it was
 * declared, and the run's other failures (a finalizer that failed too, a
 * parallel branch), which the failure's record then carries as `related`
 * instead of losing them. The first record for an error wins.
 */
export function recordFailureRun(error: unknown, kind: FailureKind, related: readonly unknown[] = []): void {
  if (!isObject(error) || runs().has(error)) return;
  runs().set(error, Object.freeze({ kind, related: Object.freeze([...related]) }));
}

/** Declared failure or defect, for an error that left Effect through the reporting bridge. */
export function readFailureKind(error: unknown): FailureKind | undefined {
  return isObject(error) ? runs().get(error)?.kind : undefined;
}

/** Let application classifiers inspect the original failure after an error mapping. */
export function readFailureErrorChain(error: unknown): readonly object[] {
  return errorChain(recordedPhase(error)?.origin ?? error);
}

export function recordFailurePhase(error: unknown, phase: string, durationMs: number): void {
  if (!isObject(error) || recordedPhase(error) !== undefined || isFrameworkControlFlow(error)) return;
  phases().set(error, {
    origin: error,
    diagnostic: Object.freeze({
      phase,
      durationMs: Math.min(Number.MAX_SAFE_INTEGER,
        Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs)) : 0),
    }),
  });
}

/** Preserve the first/deepest phase and its error origin across owner mappings. */
export function transferFailurePhase(source: unknown, target: unknown): void {
  if (!isObject(target) || recordedPhase(target) !== undefined) return;
  const recorded = recordedPhase(source);
  if (recorded !== undefined) phases().set(target, recorded);
}

/** Milliseconds on a monotonic clock: what a failure phase's elapsed time is measured on. */
export type MonotonicMillis = () => number;

const monotonicMillis: MonotonicMillis = () => performance.now();

/**
 * Runs `operation` as a named phase: a failure records the phase and its
 * elapsed time on `now` (the first, deepest phase wins). Tests pass their own
 * `now`; Effect code takes `withFailurePhase`, which reads the `Clock`.
 */
export function runFailurePhase<Result>(
  phase: string,
  operation: () => Result | Promise<Result>,
  now: MonotonicMillis = monotonicMillis,
): Promise<Result> {
  return traceOperation(phase, () => {
    const startedAt = now();
    return runPromise(portStep(operation).pipe(
      Effect.tapError((error) => Effect.sync(() => recordFailurePhase(error, phase, now() - startedAt))),
    ));
  });
}

/** The synchronous form of `runFailurePhase`. */
export function runFailurePhaseSync<Result>(
  phase: string,
  operation: () => Result,
  now: MonotonicMillis = monotonicMillis,
): Result {
  const startedAt = now();
  try {
    return operation();
  } catch (error) {
    recordFailurePhase(error, phase, now() - startedAt);
    throw error;
  }
}

/**
 * The failure as thrown: name, message, stack, own properties and cause chain.
 * When an owner mapping replaced the error, `origin` is the original failure.
 */
export type SerializedFailure = Readonly<{
  name: string;
  message: string;
  stack?: string;
  properties?: Readonly<Record<string, unknown>>;
  cause?: SerializedFailure;
  origin?: SerializedFailure;
  /** Other failures of the same Effect run, at most four. */
  related?: readonly SerializedFailure[];
}>;

/**
 * Runtime facts for any log: the original failure's error type, the documented
 * Workers/Durable Object exception flags, the serialized exception and the
 * invocation it happened in, with the other work its isolate was running.
 * Classification remains with the owning application.
 */
export type RuntimeFailureFacts = Readonly<{
  errorType: string;
  retryable?: boolean;
  overloaded?: boolean;
  remote?: boolean;
  /** Declared Effect failure or defect, when the failure left Effect through the reporting bridge. */
  failureKind?: FailureKind;
  exception?: SerializedFailure;
  invocation?: InvocationFacts;
}>;

const MAX_COLLECTION_ITEMS = 50;
const MAX_RELATED_FAILURES = 4;
const ERROR_FIELDS: ReadonlySet<string> = new Set(['name', 'message', 'stack', 'cause']);
const QUERY_ERROR_FIELDS: ReadonlySet<string> = new Set([...ERROR_FIELDS, 'params']);
// Credentials stay out of telemetry; error details do not.
const CREDENTIAL_KEY = /authorization|cookie|password|secret|token|api[-_]?key|credential|private[-_]?key|session[-_]?key|signature/iu;

function ownBoolean(error: object, key: string): boolean | undefined {
  const value: unknown = Object.getOwnPropertyDescriptor(error, key)?.value;
  return typeof value === 'boolean' ? value : undefined;
}

/** Reads `name` without invoking user getters; DOMException exposes a native one. */
function errorName(error: object): string {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) return error.name;
  for (let target: object | null = error; target !== null; target = Object.getPrototypeOf(target) as object | null) {
    const property = Object.getOwnPropertyDescriptor(target, 'name');
    if (property !== undefined) return 'value' in property && typeof property.value === 'string' ? property.value : 'Object';
  }
  return 'Object';
}

/** Redacts URL queries, then bounds the text. */
function loggedText(value: string): string {
  const redacted = redactUrlQueries(value);
  const limit = REPORTED_FAILURE_LIMITS.textLength;
  return redacted.length <= limit ? redacted : `${redacted.slice(0, limit)}…`;
}

// V8 exposes `stack` through one shared accessor and DOMException its `message`
// through a prototype accessor. Reporting calls only these, never an application
// getter (V8 may still read `name`/`message` while first formatting a stack).
const ENGINE_ACCESSORS: ReadonlySet<unknown> = new Set([
  Object.getOwnPropertyDescriptor(new Error(), 'stack')?.get,
  typeof DOMException === 'undefined' ? undefined : Object.getOwnPropertyDescriptor(DOMException.prototype, 'message')?.get,
].filter(getter => getter !== undefined));

function readText(error: object, key: 'message' | 'stack'): string | undefined {
  try {
    for (let target: object | null = error; target !== null; target = Object.getPrototypeOf(target) as object | null) {
      const property = Object.getOwnPropertyDescriptor(target, key);
      if (property === undefined) continue;
      const value: unknown = 'value' in property ? property.value
        : ENGINE_ACCESSORS.has(property.get) ? property.get!.call(error) : undefined;
      return typeof value === 'string' ? value : undefined;
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A throwing accessor or proxy inside a reported error leaves its text unavailable; reporting it would recurse into this serializer.
  } catch {}
  return undefined;
}

function jsonValue(value: unknown, ancestors: readonly object[]): unknown {
  if (typeof value === 'string') return loggedText(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value !== 'object') return undefined;
  if (ancestors.includes(value)) return '[Circular]';
  if (ancestors.length >= REPORTED_FAILURE_LIMITS.depth) return '[Truncated]';
  if (value instanceof Error) return serializeValue(value, ancestors);
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const nested = [...ancestors, value];
  return Array.isArray(value)
    ? value.slice(0, MAX_COLLECTION_ITEMS).map(item => jsonValue(item, nested) ?? null)
    : ownProperties(value, nested);
}

/** Own data properties only: reporting never runs a getter. */
function ownProperties(
  value: object,
  ancestors: readonly object[],
  skipped?: ReadonlySet<string>,
): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  try {
    let count = 0;
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string' || skipped?.has(key)) continue;
      if (count++ >= MAX_COLLECTION_ITEMS) break;
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
      if (descriptor === undefined || !('value' in descriptor)) continue;
      const item = CREDENTIAL_KEY.test(key) ? '[Redacted]' : jsonValue(descriptor.value, ancestors);
      if (item !== undefined) properties[key] = item;
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A throwing proxy inside a reported error keeps the properties read before it threw; reporting the proxy would recurse into this serializer.
  } catch {}
  return properties;
}

/** An own data property, never a getter; a throwing proxy reads as absent. */
function ownData(value: object, key: string): unknown {
  try {
    const descriptor = Reflect.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The issues of a Zod error: Zod 4 marks its errors with an own `_zod`, Zod 3
 * by their name. Undefined for any other value.
 */
function zodIssues(error: object): readonly unknown[] | undefined {
  const issues = ownData(error, 'issues');
  if (!Array.isArray(issues)) return undefined;
  const internals = ownData(error, '_zod');
  return (typeof internals === 'object' && internals !== null) || errorName(error) === 'ZodError'
    ? issues : undefined;
}

/**
 * One Zod issue as a record carries it: where, which check, the expected type
 * and Zod's message. Its other fields are left out, because some of them can
 * hold the parsed input (`input`, `received`, `keys`, `params`).
 */
function zodIssue(issue: unknown): Record<string, unknown> {
  if (!isObject(issue)) return {};
  const path = ownData(issue, 'path');
  const code = ownData(issue, 'code');
  const expected = ownData(issue, 'expected');
  const message = ownData(issue, 'message');
  return {
    ...(Array.isArray(path) ? {
      path: path.slice(0, MAX_COLLECTION_ITEMS).map((segment: unknown) => (
        typeof segment === 'number' ? segment : loggedText(String(segment))
      )),
    } : {}),
    ...(typeof code === 'string' ? { code: loggedText(code) } : {}),
    ...(typeof expected === 'string' ? { expected: loggedText(expected) } : {}),
    ...(typeof message === 'string' ? { message: loggedText(message) } : {}),
  };
}

function serializeCause(cause: unknown, ancestors: readonly object[]): SerializedFailure {
  if (isObject(cause) && ancestors.includes(cause)) return { name: 'Circular', message: '' };
  return ancestors.length >= REPORTED_FAILURE_LIMITS.depth
    ? { name: 'Truncated', message: '' } : serializeValue(cause, ancestors);
}

// Zod formats its lazy message (including any reported input) into the stack.
// Keep only V8 frames, even when the message getter cannot be read safely.
function zodStack(stack: string, name: string, message: string): string {
  const frames = stack.indexOf('\n    at ');
  return `${name}: ${message}${frames < 0 ? '' : stack.slice(frames)}`;
}

function serializeValue(value: unknown, ancestors: readonly object[]): SerializedFailure {
  if (!isObject(value)) return { name: value === null ? 'null' : typeof value, message: loggedText(String(value)) };
  const nested = [...ancestors, value];
  const name = errorName(value);
  const rawMessage = readText(value, 'message') ?? '';
  // A Zod error repeats its issues in its message, its stack header and its
  // internal `_zod`; the record keeps them once, as `issues`, with their count
  // as the message.
  const issues = zodIssues(value);
  // Drizzle includes bound values in both the message and its stack header.
  const queryMessage = issues === undefined ? parameterizedQueryMessage(value, rawMessage) : undefined;
  const message = issues !== undefined
    ? `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`
    : queryMessage ?? rawMessage;
  const rawStack = readText(value, 'stack');
  const stack = rawStack === undefined ? undefined
    : issues !== undefined ? loggedText(zodStack(rawStack, name, message))
    : loggedText(rawMessage === '' || message === rawMessage ? rawStack : rawStack.replaceAll(rawMessage, () => message));
  const properties: Record<string, unknown> = issues !== undefined
    ? { issues: issues.slice(0, MAX_COLLECTION_ITEMS).map(zodIssue) }
    : ownProperties(value, nested, queryMessage === undefined ? ERROR_FIELDS : QUERY_ERROR_FIELDS);
  if (queryMessage !== undefined) properties.params = '[Redacted]';
  let cause: unknown;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, 'cause');
    cause = descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined;
  } catch {
    cause = undefined;
  }
  return {
    name,
    message: loggedText(message),
    ...(stack === undefined ? {} : { stack }),
    ...(Object.keys(properties).length === 0 ? {} : { properties }),
    ...(cause === undefined ? {} : { cause: serializeCause(cause, nested) }),
  };
}

function serializeOrigin(error: unknown): SerializedFailure | undefined {
  const origin = recordedPhase(error)?.origin;
  return origin === undefined || errorChain(error).includes(origin) ? undefined : serializeValue(origin, []);
}

/** The original failure after an owner mapping replaced it; otherwise undefined. */
export function serializeFailureOrigin(error: unknown): SerializedFailure | undefined {
  try {
    return serializeOrigin(error);
  } catch {
    return undefined;
  }
}

function serializeRelated(error: unknown): readonly SerializedFailure[] | undefined {
  const related = isObject(error) ? runs().get(error)?.related : undefined;
  if (related === undefined || related.length === 0) return undefined;
  return related.slice(0, MAX_RELATED_FAILURES).map((failure) => serializeValue(failure, []));
}

/**
 * Serializes the thrown failure and, after an owner mapping, its original
 * failure, and the other failures of the Effect run that raised it.
 */
export function serializeFailure(error: unknown): SerializedFailure {
  try {
    const serialized = serializeValue(error, []);
    const origin = serializeOrigin(error);
    const related = serializeRelated(error);
    return {
      ...serialized,
      ...(origin === undefined ? {} : { origin }),
      ...(related === undefined ? {} : { related }),
    };
  } catch {
    return { name: 'Unserializable', message: '' };
  }
}

/** Classifiers need only the error type and runtime flags, without formatting the exception or invocation. */
export function readRuntimeFailureFlags(
  chain: readonly object[],
): Pick<RuntimeFailureFacts, 'errorType' | 'retryable' | 'overloaded' | 'remote'> {
  if (chain.length === 0) return { errorType: 'non_error' };
  let retryable: boolean | undefined;
  let overloaded: boolean | undefined;
  let remote: boolean | undefined;
  for (const cause of chain) {
    retryable ??= ownBoolean(cause, 'retryable');
    overloaded ??= ownBoolean(cause, 'overloaded');
    remote ??= ownBoolean(cause, 'remote');
  }
  return {
    errorType: errorName(chain.at(-1)!),
    ...(retryable === undefined ? {} : { retryable }),
    ...(overloaded === undefined ? {} : { overloaded }),
    ...(remote === undefined ? {} : { remote }),
  };
}

/** Reads the original failure, following owner mappings and causes. */
export function readRuntimeFailureFacts(error: unknown): RuntimeFailureFacts {
  try {
    const failureKind = readFailureKind(error);
    return {
      ...readRuntimeFailureFlags(readFailureErrorChain(error)),
      ...(failureKind === undefined ? {} : { failureKind }),
      exception: serializeFailure(error),
      invocation: readInvocationFacts(),
    };
  } catch {
    return { errorType: 'other' };
  }
}

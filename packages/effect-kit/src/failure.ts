import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';

/**
 * What a failed Effect run reports. A `failure` is an error the program
 * declared in its error channel; a `defect` is anything it did not (a thrown
 * exception, a rejected promise nobody mapped, `Effect.die`); `interrupted`
 * is cancellation and is never an error to report.
 */
export type CauseKind = 'failure' | 'defect' | 'interrupted';

export type CauseFailure = Readonly<{
  kind: Exclude<CauseKind, 'interrupted'>;
  /** The value as raised: identity is kept, so `instanceof` and WeakMap facts still apply. */
  error: unknown;
  /** `Effect.fn` and `Effect.withSpan` names around the failure, innermost first. */
  spans: readonly string[];
}>;

export type CauseReport = Readonly<{
  kind: CauseKind;
  /** The failure a Promise boundary throws; `undefined` only when `kind` is `interrupted`. */
  primary: CauseFailure | undefined;
  /** Every other failure of the same run, such as a finalizer that failed too. */
  others: readonly CauseFailure[];
}>;

const DEFINITION_SUFFIX = ' (definition)';

function spanNames(reason: Cause.Reason<unknown>): readonly string[] {
  const names: string[] = [];
  let frame = Context.getOrUndefined(Cause.reasonAnnotations(reason), Cause.StackTrace);
  while (frame !== undefined) {
    // `Effect.fn` records its call site and its definition; one name per span is enough.
    if (!frame.name.endsWith(DEFINITION_SUFFIX) && names.at(-1) !== frame.name) names.push(frame.name);
    frame = frame.parent;
  }
  return names;
}

/**
 * Flattens a `Cause` for a reporting boundary. Declared failures come before
 * defects, in the order `Cause.squash` uses, so `primary.error` is the value
 * `Effect.runPromise` would have rejected with.
 */
export function causeReport<E>(cause: Cause.Cause<E>): CauseReport {
  const failures: CauseFailure[] = [];
  const defects: CauseFailure[] = [];
  for (const reason of cause.reasons) {
    if (Cause.isFailReason(reason)) failures.push({ kind: 'failure', error: reason.error, spans: spanNames(reason) });
    else if (Cause.isDieReason(reason)) defects.push({ kind: 'defect', error: reason.defect, spans: spanNames(reason) });
  }
  const [primary, ...others] = [...failures, ...defects];
  return { kind: primary?.kind ?? 'interrupted', primary, others };
}

const spansSymbol = Symbol.for('daoyuan.effect-kit.failure-spans');
type SpansGlobal = typeof globalThis & { [spansSymbol]?: WeakMap<object, readonly string[]> };

function recordedSpans(): WeakMap<object, readonly string[]> {
  return (globalThis as SpansGlobal)[spansSymbol] ??= new WeakMap();
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** Keeps the span names with an error that leaves Effect through a Promise boundary. */
export function recordFailureSpans(error: unknown, spans: readonly string[]): void {
  if (!isObject(error) || spans.length === 0 || recordedSpans().has(error)) return;
  recordedSpans().set(error, Object.freeze([...spans]));
}

/**
 * The span names an error left Effect with, innermost first, or an empty list.
 * A reporter names the failed stage from the first and the operation from the last.
 */
export function readFailureSpans(error: unknown): readonly string[] {
  return (isObject(error) ? recordedSpans().get(error) : undefined) ?? [];
}

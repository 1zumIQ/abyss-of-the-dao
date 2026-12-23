import * as Cause from 'effect/Cause';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';

import { recordFailureRun, type FailureKind } from '@daoyuan/effect-kit/failure-run';

/**
 * What a failed Effect run reports. A `failure` is an error the program
 * declared in its error channel; a `defect` is anything it did not (a thrown
 * exception, a rejected promise nobody mapped, `Effect.die`); `interrupted`
 * is cancellation and is never an error to report.
 */
export type CauseKind = FailureKind | 'interrupted';

export type CauseFailure = Readonly<{
  kind: FailureKind;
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

/**
 * Every failure of a report, primary first, each raised value once: what a
 * boundary that reports them all raises, so a value two branches share is
 * not reported twice.
 */
export function distinctFailures(report: CauseReport): readonly CauseFailure[] {
  const seen = new Set<unknown>();
  return [report.primary, ...report.others].filter((failure): failure is CauseFailure => {
    if (failure === undefined || seen.has(failure.error)) return false;
    seen.add(failure.error);
    return true;
  });
}

/**
 * Keeps each failure's kind and spans with it, and the run's other failures
 * with the primary one, for the readers of `@daoyuan/effect-kit/failure-run`.
 * Every exit from Effect calls it before it hands a failure on.
 */
export function recordReport(report: CauseReport): void {
  const [primary, ...others] = distinctFailures(report);
  if (primary === undefined) return;
  recordFailureRun(primary.error, { ...primary, related: others.map(({ error }) => error) });
  for (const failure of others) recordFailureRun(failure.error, failure);
}

/**
 * For a boundary that settles every failure inside Effect, such as a step that
 * classifies it as retryable or terminal: a defect becomes a failure of the
 * same value, after its kind and the run's other failures are recorded as
 * every exit from Effect records them. A classifier can then still tell a defect
 * from a declared failure with `readFailureKind`, and the reporter keeps the
 * other failures as `related`. A Cause without a defect passes through.
 */
export function failWithRecordedDefects<A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, unknown, R> {
  return Effect.catchCauseIf(self, Cause.hasDies, (cause) => Effect.suspend(() => {
    const report = causeReport(cause);
    recordReport(report);
    return Effect.fail(report.primary?.error);
  }));
}

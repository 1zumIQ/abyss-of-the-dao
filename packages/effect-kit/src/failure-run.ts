/**
 * What an error's Effect run knew about it when it left Effect. Every exit
 * (`runPromise`, `fork`, `lifetime.await`) records it, so a reporter reads the
 * same facts whichever way the failure left. This module imports nothing, so a
 * reporter in an entry that must not load Effect can still read them.
 */

/**
 * Whether a failure was declared in an Effect's error channel (`failure`) or
 * was not (`defect`: a thrown exception, an unmapped rejection, `Effect.die`).
 */
export type FailureKind = 'failure' | 'defect';

type FailureRun = Readonly<{
  kind: FailureKind;
  spans: readonly string[];
  related: readonly unknown[];
}>;

const runSymbol = Symbol.for('daoyuan.effect-kit.failure-run');
type RunGlobal = typeof globalThis & { [runSymbol]?: WeakMap<object, FailureRun> };

function runs(): WeakMap<object, FailureRun> {
  return (globalThis as RunGlobal)[runSymbol] ??= new WeakMap();
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

function recordedRun(error: unknown): FailureRun | undefined {
  return isObject(error) ? runs().get(error) : undefined;
}

/**
 * Keeps a run's facts with an error that leaves Effect. An error can leave
 * several nested runs, and a Promise between two of them turns a defect into a
 * plain rejection: a defect of any run stays one, the first run that had spans
 * names them, and each run adds the failures it raised beside the error.
 */
export function recordFailureRun(
  error: unknown,
  { kind, spans = [], related = [] }: Readonly<{
    kind: FailureKind;
    spans?: readonly string[];
    related?: readonly unknown[];
  }>,
): void {
  if (!isObject(error)) return;
  const recorded = recordedRun(error);
  runs().set(error, {
    kind: recorded?.kind === 'defect' ? 'defect' : kind,
    spans: recorded !== undefined && recorded.spans.length > 0 ? recorded.spans : spans,
    related: [...new Set([...recorded?.related ?? [], ...related])],
  });
}

/**
 * The span names an error left Effect with, innermost first, or an empty list.
 * A reporter names the failed stage from the first and the operation from the last.
 */
export function readFailureSpans(error: unknown): readonly string[] {
  return recordedRun(error)?.spans ?? [];
}

/** Declared failure or defect, for an error that left Effect. */
export function readFailureKind(error: unknown): FailureKind | undefined {
  return recordedRun(error)?.kind;
}

/**
 * The other failures of the run that raised `error` (a finalizer that failed
 * too, a parallel branch), which its report carries instead of losing them.
 */
export function readRelatedFailures(error: unknown): readonly unknown[] {
  return recordedRun(error)?.related ?? [];
}

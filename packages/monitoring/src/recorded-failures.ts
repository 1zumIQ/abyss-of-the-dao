import { failureCauses } from '@daoyuan/monitoring/failure-facts';

/**
 * Which errors this isolate already recorded, and under which failure ID. One
 * error has one record: a wrapper that sees it again writes nothing, and a
 * response mapped from it carries that record's ID.
 */

export type RecordedFailureLevel = 'warning' | 'error' | 'fatal';

type RecordedFailure = Readonly<{ failureId: string; level: RecordedFailureLevel }>;

const LEVEL_WEIGHT: Readonly<Record<RecordedFailureLevel, number>> = { warning: 1, error: 2, fatal: 3 };
const recordedSymbol = Symbol.for('daoyuan.monitoring.recorded-failures');
type RecordedGlobal = typeof globalThis & { [recordedSymbol]?: WeakMap<object, RecordedFailure> };

function records(): WeakMap<object, RecordedFailure> {
  return (globalThis as RecordedGlobal)[recordedSymbol] ??= new WeakMap();
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/**
 * Claims the record of `error` for `failureId` before it is written. False
 * when the error already has a record at this level or a higher one, which the
 * caller must not repeat; a higher level supersedes a warning, such as an
 * attempt that turned out to be the last. A thrown primitive has no identity
 * and is always the caller's to record.
 */
export function claimFailureRecord(
  error: unknown,
  failureId: string,
  level: RecordedFailureLevel = 'error',
): boolean {
  if (!isObject(error)) return true;
  const previous = records().get(error);
  if (previous !== undefined && LEVEL_WEIGHT[previous.level] >= LEVEL_WEIGHT[level]) return false;
  records().set(error, Object.freeze({ failureId, level }));
  return true;
}

/** The failure ID `error` itself was recorded under in this isolate, or null. */
export function recordedFailureId(error: unknown): string | null {
  return isObject(error) ? records().get(error)?.failureId ?? null : null;
}

/**
 * Gives `copy` the record of `original` or of a cause it carries. A failure
 * that crosses an RPC boundary arrives as another object, such as the error a
 * Workflow step rejects with; it is still the failure its callback recorded.
 */
export function shareFailureRecord(original: unknown, copy: unknown): void {
  const recorded = failureCauses(original).map((cause) => records().get(cause)).find((record) => record !== undefined);
  if (recorded !== undefined && isObject(copy) && !records().has(copy)) records().set(copy, recorded);
}

/**
 * Whether `error` or a cause its report covers was already recorded in this
 * isolate, at `level` or above. A repeated attempt's warning never stands in
 * for the failure that ended the work.
 */
export function isFailureRecorded(error: unknown, level: RecordedFailureLevel = 'warning'): boolean {
  return failureCauses(error).some((cause) => {
    const recorded = records().get(cause);
    return recorded !== undefined && LEVEL_WEIGHT[recorded.level] >= LEVEL_WEIGHT[level];
  });
}

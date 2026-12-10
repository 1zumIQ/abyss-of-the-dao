import 'server-only';

import {
  readFailureOperation,
  readFailurePhase,
  readFailureStage,
  readRuntimeFailureFacts,
  type FailurePhase,
  type RuntimeFailureFacts,
} from '@daoyuan/monitoring/failure-phase';
import { createFailureId } from '@daoyuan/monitoring/failure-reference';

/**
 * The one server failure record of the Workers that write their failures as
 * JSON console lines (Wiki, Check IP, and the Notification Worker once it
 * adopts it). Workshop's `workshop.failure` record keeps its own validated
 * schema and carries the same runtime facts.
 *
 * A record is one line in Workers Logs: `console.error` for a failure, which
 * Workers Issues tracks, `console.warn` for an expected condition operators
 * count. Its fields are flat, so the filters operators already use
 * (`event`, `failureId`, `operation`, `stage`, `exception`, `invocation.*`)
 * keep working.
 */

/** The producer that wrote the record. */
export type ServerFailureApp = 'wiki' | 'check-ip' | 'notifications';

/** A write's known state effect; a lost acknowledgement is `unknown`. */
export type ServerFailureOutcome = 'not_submitted' | 'committed' | 'partial' | 'unknown';

export type ServerFailureLevel = 'error' | 'warning';

/**
 * What the owner knows about a failure: the record's fixed `event` name, its
 * fixed operation, the deepest known stage, a single-token reason, the
 * outcome of a write, and any further facts (IDs, counts, sizes, statuses).
 * Never request bodies, user content or credentials.
 */
export type ServerFailureFacts = Readonly<Record<string, unknown> & {
  event: string;
  /** An ID the failure already has, such as one a response will carry. */
  failureId?: string;
  operation?: string;
  stage?: string;
  reason?: string;
  outcome?: ServerFailureOutcome;
}>;

export type ServerFailureRecord = Readonly<ServerFailureFacts
  & Partial<RuntimeFailureFacts>
  & Partial<FailurePhase>
  & {
    failureId: string;
    app: ServerFailureApp;
  }>;

function newFailureId(): string {
  return createFailureId() ?? crypto.randomUUID();
}

function derivedFacts(error: unknown): Partial<RuntimeFailureFacts> & Partial<FailurePhase> {
  return error === undefined ? {} : { ...readRuntimeFailureFacts(error), ...readFailurePhase(error) };
}

/**
 * Builds the record for `facts` and the error that caused it: the failure ID,
 * the runtime facts (`errorType`, the Workers exception flags, the serialized
 * `exception` with its causes and the Effect run's other failures, the
 * invocation), the owner's failure phase, and the operation and stage. An
 * owner that names no operation or stage gets the ones the error's Effect
 * spans name. The owner's facts win over derived ones.
 */
export function createServerFailureRecord(
  app: ServerFailureApp,
  facts: ServerFailureFacts,
  error?: unknown,
): ServerFailureRecord {
  const operation = facts.operation ?? (error === undefined ? undefined : readFailureOperation(error));
  const stage = facts.stage ?? (error === undefined ? undefined : readFailureStage(error));
  return {
    ...derivedFacts(error),
    ...facts,
    ...(operation === undefined ? {} : { operation }),
    ...(stage === undefined ? {} : { stage }),
    failureId: facts.failureId ?? newFailureId(),
    app,
  };
}

const recordedSymbol = Symbol.for('daoyuan.monitoring.recorded-failures');
type RecordedGlobal = typeof globalThis & { [recordedSymbol]?: WeakMap<object, string> };

function recordedFailures(): WeakMap<object, string> {
  return (globalThis as RecordedGlobal)[recordedSymbol] ??= new WeakMap();
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/**
 * The failure ID an error was already recorded under in this isolate, so an
 * entry point that sees the error again (a Cron pass, an alarm) does not
 * record it twice and a response mapped from it carries that record's ID.
 */
export function recordedServerFailureId(error: unknown): string | undefined {
  try {
    return isObject(error) ? recordedFailures().get(error) : undefined;
  } catch {
    return undefined;
  }
}

/** Remembers the record an error was written under; the first record wins. */
export function rememberServerFailureId(error: unknown, failureId: string): void {
  if (!isObject(error)) return;
  try {
    if (!recordedFailures().has(error)) recordedFailures().set(error, failureId);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Correlation is best-effort.
  } catch {}
}

/** Writes the record as one JSON console line. Diagnostics never replace the failing operation's outcome. */
export function writeServerFailureRecord(record: ServerFailureRecord, level: ServerFailureLevel = 'error'): void {
  try {
    const line = JSON.stringify(record);
    if (level === 'warning') console.warn(line);
    else console.error(line);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- An unserializable fact must not replace the failure being reported.
  } catch {}
}

/**
 * Builds and writes one failure record and remembers the error under its ID.
 * Returns the ID, for the response header and the copied report.
 */
export function logServerFailure(
  app: ServerFailureApp,
  facts: ServerFailureFacts,
  error?: unknown,
  level: ServerFailureLevel = 'error',
): string {
  let record: ServerFailureRecord;
  try {
    record = createServerFailureRecord(app, facts, error);
  } catch {
    record = { event: facts.event, failureId: facts.failureId ?? newFailureId(), app };
  }
  writeServerFailureRecord(record, level);
  rememberServerFailureId(error, record.failureId);
  return record.failureId;
}

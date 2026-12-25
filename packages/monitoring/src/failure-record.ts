import 'server-only';

import {
  readFailureOperation,
  readFailurePhase,
  readFailureStage,
  readRuntimeFailureFacts,
  type FailurePhase,
  type RuntimeFailureFacts,
} from '@daoyuan/monitoring/failure-phase';
import { readFailureFacts, readFailureFault, type FailureFault, type FailureOutcome } from '@daoyuan/monitoring/failure-facts';
import { createFailureId } from '@daoyuan/monitoring/failure-reference';
import { claimFailureRecord, recordedFailureId } from '@daoyuan/monitoring/recorded-failures';

/**
 * The one server failure record of the Workers that write their failures as
 * JSON console lines (Wiki, Check IP, the OG Worker, and the Notification
 * Worker once it adopts it). Workshop's `workshop.failure` record keeps its own validated
 * schema and carries the same runtime facts.
 *
 * A record is one line in Workers Logs: `console.error` for a failure, which
 * Workers Issues tracks, `console.warn` for an expected condition operators
 * count. Its fields are flat, so the filters operators already use
 * (`event`, `failureId`, `operation`, `stage`, `exception`, `invocation.*`)
 * keep working.
 */

/** The producer that wrote the record. */
export type ServerFailureApp = 'wiki' | 'check-ip' | 'notifications' | 'og';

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
  outcome?: FailureOutcome;
}>;

export type ServerFailureRecord = Readonly<ServerFailureFacts
  & Partial<RuntimeFailureFacts>
  & Partial<FailurePhase>
  & {
    failureId: string;
    app: ServerFailureApp;
    /** The shared component that failed below the operation, when it names itself. */
    fault?: FailureFault;
  }>;

function derivedFacts(error: unknown): Partial<RuntimeFailureFacts> & Partial<FailurePhase> {
  return error === undefined ? {} : { ...readRuntimeFailureFacts(error), ...readFailurePhase(error) };
}

/**
 * Builds the record for `facts` and the error that caused it: the failure ID,
 * the runtime facts (`errorType`, the Workers exception flags, the serialized
 * `exception` with its causes and the Effect run's other failures, the
 * invocation), the owner's failure phase, and the operation and stage. An
 * owner that names no operation or stage gets the ones the error's Effect
 * spans name. The owner's facts win over those the error states, which win
 * over derived ones.
 */
export function createServerFailureRecord(
  app: ServerFailureApp,
  facts: ServerFailureFacts,
  error?: unknown,
): ServerFailureRecord {
  const fault = readFailureFault(error);
  const stated = readFailureFacts(error);
  const reason = facts.reason ?? stated?.reason;
  const operation = facts.operation ?? (error === undefined ? undefined : readFailureOperation(error));
  const stage = facts.stage ?? stated?.stage ?? (error === undefined ? undefined : readFailureStage(error));
  return {
    ...derivedFacts(error),
    ...facts,
    ...(operation === undefined ? {} : { operation }),
    ...(stage === undefined ? {} : { stage }),
    ...(reason === undefined ? {} : { reason }),
    ...(fault === undefined ? {} : { fault }),
    failureId: facts.failureId ?? createFailureId(),
    app,
  };
}

/** Writes the record as one JSON console line. Diagnostics never replace the failing operation's outcome. */
function writeServerFailureRecord(record: ServerFailureRecord, level: ServerFailureLevel = 'error'): void {
  try {
    const line = JSON.stringify(record);
    if (level === 'warning') console.warn(line);
    else console.error(line);
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- An unserializable fact must not replace the failure being reported.
  } catch {}
}

/** The failure ID an error is recorded under, and the record when this call wrote it. */
export type ServerFailureReport = Readonly<{
  failureId: string;
  /** Null when an owner recorded the same error first: its record, under `failureId`, is the only one. */
  record: ServerFailureRecord | null;
}>;

/**
 * Builds and writes the one record of a failure. An error that already has a
 * record in this isolate gets no second one; its ID is returned, so a response
 * mapped from the error still resolves to a record.
 */
export function recordServerFailure(
  app: ServerFailureApp,
  facts: ServerFailureFacts,
  error?: unknown,
  level: ServerFailureLevel = 'error',
): ServerFailureReport {
  let record: ServerFailureRecord;
  try {
    record = createServerFailureRecord(app, facts, error);
  } catch {
    record = { event: facts.event, failureId: facts.failureId ?? createFailureId(), app };
  }
  if (!claimFailureRecord(error, record.failureId, level)) {
    return { failureId: recordedFailureId(error) ?? record.failureId, record: null };
  }
  writeServerFailureRecord(record, level);
  return { failureId: record.failureId, record };
}

/** `recordServerFailure` for a caller that needs only the ID, for its response header and copied report. */
export function logServerFailure(
  app: ServerFailureApp,
  facts: ServerFailureFacts,
  error?: unknown,
  level: ServerFailureLevel = 'error',
): string {
  return recordServerFailure(app, facts, error, level).failureId;
}

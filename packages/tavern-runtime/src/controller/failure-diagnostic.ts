import {
  WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT,
  boundWorkshopTavernFailureEvidenceV4,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernFailureEvidence,
  type WorkshopTavernHostMessage,
} from '@daoyuan/domain/tavern';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
  type WorkshopTavernMutationConflict,
} from '../adapters';
import { diagnoseTavernHostFailure } from '../shared/diagnostics';

import {
  WorkshopTavernTargetMaterializationError,
  type FailureField,
  type FailureReason,
} from './support';
import {
  WorkshopTavernApplyReadbackMismatchError,
  type ApplyReadbackSlot,
} from './readback';

export type SessionInvalidationReason = Extract<
  WorkshopTavernHostMessage,
  { type: 'session-invalidated' }
>['reason'];

/** Console/Sentry-only: which local invalidation ended the session before final readback. */
export class WorkshopTavernFinalSessionInvalidatedError extends TypeError {
  // 'character-changed' is the protocol reason, which also covers a character
  // that could not be re-validated; 'session-closed' is a host or frame close.
  constructor(
    readonly invalidation: SessionInvalidationReason | 'session-closed',
    options?: ErrorOptions,
  ) {
    super('Final installation verification failed: session-invalidated', options);
    this.name = 'WorkshopTavernFinalSessionInvalidatedError';
  }
}

/** The protocol field that names each final readback slot. */
const readbackSlotFields = {
  'character-id': 'character-id',
  bindings: 'worldbook-bindings',
  'managed-worldbook': 'worldbook',
  'workshop-regexes': 'regexes',
  'workshop-scripts': 'character-scripts',
  'card-regexes': 'character-regex',
  'card-scripts': 'character-scripts',
  'primary-worldbooks': 'primary-worldbooks',
  'replacement-targets': 'replacements',
  blocked: 'snapshot-blocked',
} as const satisfies Readonly<Record<ApplyReadbackSlot, FailureField>>;

/** The wire reason naming each owner comparison that refuses a write. */
const conflictReasons = {
  'cache-diverged': 'conflict-cache-diverged',
  'target-exists': 'conflict-target-exists',
  'target-changed': 'conflict-target-changed',
} as const satisfies Readonly<Record<WorkshopTavernMutationConflict, FailureReason>>;

const sessionInvalidationReasons = {
  'character-changed': 'character-changed',
  closed: 'session-closed',
  reloaded: 'session-reloaded',
  'session-closed': 'session-closed',
} as const satisfies Readonly<Record<
  WorkshopTavernFinalSessionInvalidatedError['invalidation'],
  FailureReason
>>;

export function safeFailureDiagnostic(
  error: unknown,
  fallback: WorkshopTavernFailureDiagnostic,
  preserveAdapterStage = true,
): WorkshopTavernFailureDiagnostic {
  if (error instanceof WorkshopTavernTargetMaterializationError) {
    return {
      stage: fallback.stage,
      field: error.field,
      reason: error.reason,
      ...(error.subject === undefined ? {} : error.subject),
    };
  }
  if (error instanceof WorkshopTavernApplyReadbackMismatchError) {
    return {
      stage: fallback.stage,
      field: readbackSlotFields[error.slot],
      reason: error.reason,
    };
  }
  if (error instanceof WorkshopTavernFinalSessionInvalidatedError) {
    return {
      stage: fallback.stage,
      field: fallback.field ?? 'snapshot',
      reason: sessionInvalidationReasons[error.invalidation],
    };
  }
  if (error instanceof WorkshopTavernMutationConflictError) {
    // An expected refusal names its comparison, never an unexpected error.
    return {
      stage: fallback.stage,
      ...(fallback.field === undefined ? {} : { field: fallback.field }),
      reason: error.conflict === null ? 'conflict-unclassified' : conflictReasons[error.conflict],
    };
  }
  if (!(error instanceof WorkshopTavernAdapterError)) return { ...diagnoseTavernHostFailure(error), ...fallback };
  const stage = preserveAdapterStage
    ? error.diagnostic.stage
    : fallback.stage;
  const field = error.diagnostic.field ?? fallback.field;
  return {
    ...error.diagnostic,
    stage,
    ...(field === undefined ? {} : { field }),
  };
}

/** The host write one apply or maintenance step submits. */
export type ApplyWriteTarget =
  | 'character-regexes'
  | 'character-scripts'
  | 'primary-worldbook'
  | 'managed-worldbook'
  | 'character-binding'
  | 'worldbook-deletion'
  | 'global-reset';

/**
 * What is known about one write: `confirmed` returned successfully,
 * `not-submitted` and `conflict-not-applied` carry the adapter's proof that
 * nothing was written, and `unknown` lacks durable confirmation (for example
 * an acknowledged save awaiting final readback or a lost response).
 */
export type ApplyWriteRecord = Readonly<{
  target: ApplyWriteTarget;
  outcome: 'confirmed' | 'not-submitted' | 'conflict-not-applied' | 'unknown';
  elapsedMs: number;
}>;

/**
 * Summary of the state an apply left behind. `confirmed` needs every planned
 * write submitted (`writeSetComplete`): an apply that stopped after confirmed
 * writes, before the rest were submitted, is a known partial change.
 */
export function applyPersistenceEvidence(
  writes: readonly ApplyWriteRecord[],
  writeSetComplete: boolean,
) {
  const confirmed = writes.filter(({ outcome }) => outcome === 'confirmed').length;
  const unknown = writes.some(({ outcome }) => outcome === 'unknown');
  const completion = confirmed === 0 && !unknown
    ? 'not-submitted'
    : unknown
      ? confirmed === 0 ? 'unknown' : 'partial-unknown'
      : confirmed === writes.length && writeSetComplete
        ? 'confirmed'
        : 'partial-confirmed';
  return { completion, writes };
}

/**
 * Final verification outcome: never reached, the final capture or one
 * readback slot unreadable, a slot that differs or cannot be compared, or the
 * session invalidated before the comparison.
 */
export function applyVerificationEvidence(
  error: unknown,
  reached: boolean,
  finalCaptureFailed: boolean,
) {
  if (!reached) return { status: 'not-reached' } as const;
  if (finalCaptureFailed) return { status: 'unreadable', slot: null } as const;
  if (error instanceof WorkshopTavernApplyReadbackMismatchError) {
    return {
      status: error.reason === 'readback-mismatch'
        ? 'mismatch'
        : error.reason === 'readback-uncomparable' ? 'uncomparable' : 'unreadable',
      slot: error.slot,
    } as const;
  }
  if (error instanceof WorkshopTavernFinalSessionInvalidatedError) {
    return { status: 'session-invalidated', invalidation: error.invalidation } as const;
  }
  return { status: 'failed', slot: null } as const;
}

/** A maintenance's final inspection that does not show its planned result. */
export type MaintenanceVerificationEvidence = Readonly<{ status: 'mismatch'; slot: 'installations' }>;

/**
 * Whether the captured Installation Ledger was read, absent or never
 * obtained. A Ledger that was not read is never reported as empty.
 */
export function capturedLedgerEvidence(capture: Readonly<{
  snapshot: Readonly<{
    installation: Readonly<{
      installationId: string;
      revision: number;
      packages: readonly Readonly<{ entries: readonly unknown[] }>[];
    }> | null;
  }>;
}> | null) {
  if (capture === null) return { status: 'not-read' } as const;
  const installation = capture.snapshot.installation;
  if (installation === null) return { status: 'no-installation' } as const;
  return {
    status: 'read',
    installationId: installation.installationId,
    revision: installation.revision,
    packageCount: installation.packages.length,
    entryCount: installation.packages.reduce((total, { entries }) => total + entries.length, 0),
  } as const;
}

/** The first error among a failure and its reported causes that names its host operation. */
function hostOperationFailure(error: unknown): Readonly<Record<string, unknown>> | null {
  let current = error;
  for (let depth = 0; depth <= REPORTED_FAILURE_LIMITS.causes; depth += 1) {
    if (typeof current !== 'object' || current === null) return null;
    if (Object.hasOwn(current, 'hostOperation')) return current as Readonly<Record<string, unknown>>;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * The wire's request rows are strict and predate the body fields and the
 * `downloading-body` phase: a row with more keys would replace the whole
 * section with an `omitted` marker. They carry endpoint, phase and the two
 * timings, with a streamed body reported as `reading-body`. The full rows stay
 * on the error, which reaches the Scripts-side report.
 */
function wireRequests(requests: unknown): unknown {
  if (!Array.isArray(requests)) return requests ?? null;
  return requests.map((request: unknown) => {
    if (typeof request !== 'object' || request === null) return request;
    const { endpoint, phase, elapsedMs, responseMs } = request as Record<string, unknown>;
    return {
      endpoint,
      phase: phase === 'downloading-body' ? 'reading-body' : phase,
      elapsedMs,
      ...(responseMs === undefined ? {} : { responseMs }),
    };
  });
}

/**
 * The host read behind a failure, from the timing the adapter attached:
 * whether it timed out or settled with an error, and the owned bridge
 * requests it was waiting for. Undefined when no read names itself.
 */
function hostReadEvidence(error: unknown): unknown {
  const failure = hostOperationFailure(error);
  if (failure === null) return undefined;
  const timedOut = failure.hostPhase === undefined;
  const reads = failure.reads as Readonly<{ requests?: unknown; omittedCount?: unknown }> | undefined;
  return {
    status: timedOut ? 'timed-out' : failure.hostPhase,
    operation: failure.hostOperation,
    elapsedMs: failure.elapsedMs,
    deadlineMs: timedOut ? failure.timeoutMs : failure.deadlineMs,
    requests: wireRequests(reads?.requests),
    omittedRequestCount: reads?.omittedCount ?? 0,
  };
}

/** Omits writes from the middle, so the terminal (failed) write stays last. */
function boundedWrites(writes: readonly ApplyWriteRecord[]): readonly ApplyWriteRecord[] {
  if (writes.length <= WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT) return writes;
  return [...writes.slice(0, WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT - 1), writes.at(-1)!];
}

/**
 * The refusing owner's origin and checkpoint, when the failure is a refusal
 * whose owner named them. A refusal from an older owner states neither, and
 * the section stays absent rather than guessing one.
 */
function conflictEvidence(error: unknown) {
  if (!(error instanceof WorkshopTavernMutationConflictError) || error.attribution === null) return undefined;
  return { status: 'recorded', ...error.attribution } as const;
}

/**
 * The facts a failed action sends to the Workshop page: the same Ledger,
 * persistence and verification evidence the Tavern runtime reports, plus the
 * failed host read, the refusing guard and bounded Worldbook cache-conflict
 * differences. Each section is checked on its own; one that does not fit the
 * wire is marked omitted instead of withholding the others.
 */
export function wireFailureEvidence(input: Readonly<{
  error?: unknown;
  ledger?: ReturnType<typeof capturedLedgerEvidence>;
  persistence?: ReturnType<typeof applyPersistenceEvidence>;
  verification?: ReturnType<typeof applyVerificationEvidence> | MaintenanceVerificationEvidence;
}>): WorkshopTavernFailureEvidence {
  const { persistence, verification } = input;
  return boundWorkshopTavernFailureEvidenceV4({
    ledger: input.ledger,
    persistence: persistence === undefined
      ? undefined
      : {
          status: 'recorded',
          completion: persistence.completion,
          confirmedWriteCount: persistence.writes.filter(({ outcome }) => outcome === 'confirmed').length,
          writes: boundedWrites(persistence.writes),
          omittedWriteCount: Math.max(0, persistence.writes.length - WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
        },
    verification: verification?.status === 'failed' ? { status: 'failed' } : verification,
    hostRead: hostReadEvidence(input.error),
    cacheConflict: input.error instanceof WorkshopTavernMutationConflictError ? input.error.cacheConflict : undefined,
    conflict: conflictEvidence(input.error),
  });
}

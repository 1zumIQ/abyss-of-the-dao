import {
  WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT,
  boundWorkshopTavernFailureEvidenceV4,
  type WorkshopTavernFailureDiagnostic,
  type WorkshopTavernFailureEvidence,
  type WorkshopTavernHostMessage,
  type WorkshopTavernWriteCompletion,
} from '@daoyuan/domain/tavern';

import {
  WorkshopTavernAdapterError,
  WorkshopTavernMutationConflictError,
} from '../adapters';
import { readHostFailureEvidence, type HostFailureEvidence } from '../host-operations/report';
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

const sessionInvalidationReasons = {
  'character-changed': 'character-changed',
  closed: 'session-closed',
  reloaded: 'session-reloaded',
  'session-closed': 'session-closed',
} as const satisfies Readonly<Record<SessionInvalidationReason | 'session-closed', FailureReason>>;

/** Console/Sentry-only: which local invalidation ended the session before final readback. */
export class WorkshopTavernFinalSessionInvalidatedError extends TypeError {
  readonly _tag = 'WorkshopTavernFinalSessionInvalidatedError';
  readonly reason: typeof sessionInvalidationReasons[keyof typeof sessionInvalidationReasons];

  // 'character-changed' is the protocol reason, which also covers a character
  // that could not be re-validated; 'session-closed' is a host or frame close.
  constructor(
    readonly invalidation: SessionInvalidationReason | 'session-closed',
    options?: ErrorOptions,
  ) {
    super('Final installation verification failed: session-invalidated', options);
    this.name = 'WorkshopTavernFinalSessionInvalidatedError';
    this.reason = sessionInvalidationReasons[invalidation];
  }
}

/** The bounded facts of a final read that failed before its one retry. */
export type FirstReadbackEvidence = Readonly<{ diagnostic: WorkshopTavernFailureDiagnostic } & HostFailureEvidence>;

/** The read that decides a mutation's outcome failed, and so did its retry. */
export class WorkshopTavernFinalCaptureError extends TypeError {
  /** The bounded facts of the first read, when its retry failed too. */
  declare readonly firstReadback?: FirstReadbackEvidence;

  constructor(cause: unknown, firstReadback?: FirstReadbackEvidence) {
    super('Final snapshot capture failed', { cause });
    this.name = 'WorkshopTavernFinalCaptureError';
    if (firstReadback !== undefined) Object.assign(this, { firstReadback });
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

/**
 * The wire diagnostic of a failed action: the stage and field its owner
 * reached or the error names, and the reason every report of it states.
 */
export function safeFailureDiagnostic(
  error: unknown,
  fallback: WorkshopTavernFailureDiagnostic,
  preserveAdapterStage = true,
): WorkshopTavernFailureDiagnostic {
  const { stage } = fallback;
  if (error instanceof WorkshopTavernAdapterError) {
    const field = error.diagnostic.field ?? fallback.field;
    return {
      ...error.diagnostic,
      stage: preserveAdapterStage ? error.diagnostic.stage : stage,
      ...(field === undefined ? {} : { field }),
    };
  }
  const stated = diagnoseTavernHostFailure(error);
  if (error instanceof WorkshopTavernTargetMaterializationError) {
    return { stage, field: error.field, ...stated, ...error.subject };
  }
  if (error instanceof WorkshopTavernApplyReadbackMismatchError) {
    return { stage, field: readbackSlotFields[error.slot], ...stated };
  }
  if (error instanceof WorkshopTavernFinalSessionInvalidatedError) {
    return { stage, field: fallback.field ?? 'snapshot', ...stated };
  }
  if (error instanceof WorkshopTavernMutationConflictError) {
    return { stage, ...(fallback.field === undefined ? {} : { field: fallback.field }), ...stated };
  }
  return { ...stated, ...fallback };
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
  const completion: WorkshopTavernWriteCompletion = confirmed === 0 && !unknown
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

/**
 * The wire's request rows are strict and predate the body fields and the
 * `downloading-body` phase: a row with more keys would replace the whole
 * section with an `omitted` marker. They carry endpoint, phase and the two
 * timings, with a streamed body reported as `reading-body`. The full rows stay
 * on the error, which reaches the Scripts-side report.
 */
function wireRequests(reads: NonNullable<HostFailureEvidence['reads']>): readonly unknown[] {
  return reads.map(({ endpoint, phase, elapsedMs, responseMs }) => ({
    endpoint,
    phase: phase === 'downloading-body' ? 'reading-body' : phase,
    elapsedMs,
    ...(responseMs === undefined ? {} : { responseMs }),
  }));
}

/**
 * The host read behind a failure, from the timing the adapter attached:
 * whether it timed out or settled with an error, and the owned bridge
 * requests it was waiting for. Undefined when no read names itself.
 */
function hostReadEvidence(host: HostFailureEvidence): unknown {
  if (host.hostOperation === undefined) return undefined;
  const timedOut = host.hostPhase === undefined;
  return {
    status: timedOut ? 'timed-out' : host.hostPhase,
    operation: host.hostOperation,
    elapsedMs: host.elapsedMs,
    deadlineMs: timedOut ? host.timeoutMs : host.deadlineMs,
    requests: host.reads === undefined ? null : wireRequests(host.reads),
    omittedRequestCount: host.omittedReadCount ?? 0,
  };
}

/** Omits writes from the middle, so the terminal (failed) write stays last. */
function boundedWrites(writes: readonly ApplyWriteRecord[]): readonly ApplyWriteRecord[] {
  if (writes.length <= WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT) return writes;
  return [...writes.slice(0, WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT - 1), writes.at(-1)!];
}

/**
 * The refusing guard's origin and checkpoint. A refusal from an older owner
 * states neither, and the section stays absent rather than guessing one.
 */
function conflictEvidence({ conflictOrigin: origin, conflictCheckpoint: checkpoint }: HostFailureEvidence): unknown {
  return origin === undefined || checkpoint === undefined
    ? undefined
    : { status: 'recorded', origin, checkpoint };
}

/** Why the final readback did not confirm the target: its blocking notices, or a first read that failed too. */
function readbackEvidence(error: unknown): unknown {
  if (error instanceof WorkshopTavernFinalCaptureError && error.firstReadback !== undefined) {
    return { status: 'recorded', firstRead: error.firstReadback.diagnostic };
  }
  if (!(error instanceof WorkshopTavernApplyReadbackMismatchError)) return undefined;
  const reasons = error.blockedReasons ?? [];
  return reasons.length === 0 ? undefined : {
    status: 'recorded',
    blocked: {
      reasons: reasons.slice(0, WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
      omittedReasonCount: Math.max(0, reasons.length - WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
    },
  };
}

/**
 * The facts a failed action sends to the Workshop page: the same Ledger,
 * persistence and verification evidence the Tavern runtime reports, plus the
 * failed host read, the refusing guard, the final readback's facts and bounded
 * Worldbook cache-conflict differences. Each section is checked on its own; one that does not fit the
 * wire is marked omitted instead of withholding the others.
 */
export function wireFailureEvidence(input: Readonly<{
  error?: unknown;
  ledger?: ReturnType<typeof capturedLedgerEvidence>;
  persistence?: ReturnType<typeof applyPersistenceEvidence>;
  verification?: ReturnType<typeof applyVerificationEvidence> | MaintenanceVerificationEvidence;
}>): WorkshopTavernFailureEvidence {
  const { persistence, verification } = input;
  const host = readHostFailureEvidence(input.error);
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
    hostRead: hostReadEvidence(host),
    cacheConflict: input.error instanceof WorkshopTavernMutationConflictError ? input.error.cacheConflict : undefined,
    conflict: conflictEvidence(host),
    readback: readbackEvidence(input.error),
  });
}

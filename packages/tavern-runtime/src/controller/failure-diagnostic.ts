import {
  WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT,
  boundWorkshopTavernFailureEvidenceV4,
  isWorkshopTavernPlanReleaseExactV1,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernApplyWrite as ApplyWriteRecord,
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

import type { CaptureRecord } from './inventory';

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

/**
 * Compare the target to the captured Ledger. The plan source can also
 * contain recovered entries. Keep only counts across final capture.
 */
export function requestedPackageChanges({ inventory }: CaptureRecord, { target }: WorkshopTavernApplyPlan) {
  const installed = inventory?.releases;
  let added = 0;
  let updated = 0;
  for (const { release } of target.packages) {
    const previous = installed?.get(release.packageId);
    if (previous === undefined) added += 1;
    else if (!isWorkshopTavernPlanReleaseExactV1(previous, release)) updated += 1;
  }
  const removed = (installed?.size ?? 0) - (target.packages.length - added);
  return { status: 'recorded', kind: 'apply', added, removed, updated } as const;
}

/**
 * Summary of the state an apply left behind. `confirmed` needs every planned
 * write submitted (`writeSetComplete`): an apply that stopped after confirmed
 * writes, before the rest were submitted, is a known partial change.
 */
export function applyPersistenceEvidence(
  writes: readonly ApplyWriteRecord[],
  writeSetComplete: boolean,
) {
  let confirmed = 0;
  let unknown = false;
  for (const { outcome } of writes) {
    if (outcome === 'confirmed') confirmed += 1;
    if (outcome === 'unknown') unknown = true;
  }
  const completion: WorkshopTavernWriteCompletion = confirmed === 0 && !unknown
    ? 'not-submitted'
    : unknown
      ? confirmed === 0 ? 'unknown' : 'partial-unknown'
      : confirmed === writes.length && writeSetComplete
        ? 'confirmed'
        : 'partial-confirmed';
  const recorded = boundedWrites(writes);
  return {
    status: 'recorded',
    completion,
    confirmedWriteCount: confirmed,
    writes: recorded,
    omittedWriteCount: writes.length - recorded.length,
  } as const;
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
  return { status: 'failed' } as const;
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

function hostCheckEvidence(error: unknown, host: HostFailureEvidence) {
  if (host.hostOperation === 'refreshCharacterEditor') {
    return { status: 'recorded', operation: host.hostOperation, checkpoint: host.hostPhase };
  }
  if (host.writeTarget !== undefined && host.timeoutMs !== undefined && host.hostOperation === undefined) {
    return { status: 'recorded', checkpoint: 'write-timeout', elapsedMs: host.elapsedMs, deadlineMs: host.timeoutMs };
  }
  if (host.unconfirmed !== undefined) return { status: 'recorded', checkpoint: host.unconfirmed };
  if (error instanceof WorkshopTavernTargetMaterializationError && error.evidence?.kind === 'script-synchronization') {
    const { kind: _kind, ...comparison } = error.evidence;
    return { status: 'recorded', checkpoint: 'script-comparison', comparison };
  }
  return undefined;
}

/**
 * The host read behind a failure, from the timing the adapter attached:
 * whether it timed out or settled with an error, and the owned bridge
 * requests it was waiting for. Undefined when no read names itself.
 */
function hostReadEvidence(host: HostFailureEvidence) {
  if (host.hostOperation === undefined || host.hostOperation === 'refreshCharacterEditor') return undefined;
  const timedOut = host.hostPhase === undefined;
  return {
    status: timedOut ? 'timed-out' : host.hostPhase,
    operation: host.hostOperation,
    elapsedMs: host.elapsedMs,
    deadlineMs: timedOut ? host.timeoutMs : host.deadlineMs,
    // The diagnostic summary excludes the free-form Content-Encoding header.
    requests: host.reads?.map(({ encoding: _encoding, ...request }) => request) ?? null,
    omittedRequestCount: host.omittedReadCount ?? 0,
  };
}

/** The host already reports host_evidence.request. A later opt-in sends
 * only the page error, so give its wire copy the bounded response facts. */
function failedRequestEvidence(request: HostFailureEvidence['request']) {
  if (request === undefined) return undefined;
  const { method, pathname, elapsedMs, response } = request;
  if (typeof response !== 'object' || response.failure === undefined) return undefined;
  const { encoding: _encoding, ...facts } = response;
  return { status: 'recorded', method, pathname, elapsedMs, response: facts };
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
function conflictEvidence({ conflictOrigin: origin, conflictCheckpoint: checkpoint }: HostFailureEvidence) {
  return origin === undefined || checkpoint === undefined
    ? undefined
    : { status: 'recorded', origin, checkpoint };
}

/** Why the final readback did not confirm the target: its blocking notices, or a first read that failed too. */
function readbackEvidence(error: unknown) {
  if (error instanceof WorkshopTavernFinalCaptureError && error.firstReadback !== undefined) {
    return { status: 'recorded', firstRead: error.firstReadback.diagnostic };
  }
  if (!(error instanceof WorkshopTavernApplyReadbackMismatchError)) return undefined;
  const reasons = error.blockedReasons ?? [];
  if (reasons.length === 0) {
    const firstDifference = error.differences?.[0];
    return firstDifference === undefined ? undefined : { status: 'recorded', firstDifference };
  }
  return {
    status: 'recorded',
    blocked: {
      reasons: reasons.slice(0, WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
      omittedReasonCount: Math.max(0, reasons.length - WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT),
    },
  };
}

/**
 * Collect bounded facts once. Only the page projection replaces sections
 * outside its protocol with an omission. The host keeps the measured facts.
 */
export function failureEvidence(input: Readonly<{
  error?: unknown;
  changes?: WorkshopTavernFailureEvidence['changes'];
  ledger?: ReturnType<typeof capturedLedgerEvidence>;
  persistence?: ReturnType<typeof applyPersistenceEvidence>;
  verification?: ReturnType<typeof applyVerificationEvidence> | MaintenanceVerificationEvidence;
}>) {
  const { error, changes, ledger, persistence, verification } = input;
  const host = readHostFailureEvidence(error);
  const hostCheck = hostCheckEvidence(error, host);
  const hostRead = hostReadEvidence(host);
  const cacheConflict = error instanceof WorkshopTavernMutationConflictError ? error.cacheConflict : undefined;
  const conflict = conflictEvidence(host);
  const readback = readbackEvidence(error);
  const diagnostics = {
    ...(changes === undefined ? {} : { changes }),
    ...(hostCheck === undefined ? {} : { hostCheck }),
    ...(ledger === undefined ? {} : { ledger }),
    ...(persistence === undefined ? {} : { persistence }),
    ...(verification === undefined ? {} : { verification }),
    ...(hostRead === undefined ? {} : { hostRead }),
    ...(cacheConflict === undefined ? {} : { cacheConflict }),
    ...(conflict === undefined ? {} : { conflict }),
    ...(readback === undefined ? {} : { readback }),
  };
  const hostRequest = failedRequestEvidence(host.request);
  const wire = boundWorkshopTavernFailureEvidenceV4(hostRequest ? { ...diagnostics, hostRequest } : diagnostics);
  return { diagnostics, wire };
}

import type {
  WorkshopTavernFailureDiagnostic,
  WorkshopTavernHostMessage,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';

import { WorkshopTavernAdapterError } from '../adapters';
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
  'card-regexes': 'character-regex',
  'primary-worldbooks': 'primary-worldbooks',
  blocked: 'snapshot-blocked',
} as const satisfies Readonly<Record<ApplyReadbackSlot, FailureField>>;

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

/** The host write one apply step submits. */
export type ApplyWriteTarget =
  | 'character-regexes'
  | 'primary-worldbook'
  | 'managed-worldbook'
  | 'character-binding';

/**
 * What is known about one write: `confirmed` returned successfully,
 * `not-submitted` and `conflict-not-applied` carry the adapter's proof that
 * nothing was written, and `unknown` failed after submission (for example a
 * lost response), so it may or may not have taken effect.
 */
export type ApplyWriteRecord = Readonly<{
  target: ApplyWriteTarget;
  outcome: 'confirmed' | 'not-submitted' | 'conflict-not-applied' | 'unknown';
  elapsedMs: number;
}>;

/** Console/Sentry-only summary of the state an apply left behind. */
export function applyPersistenceEvidence(writes: readonly ApplyWriteRecord[]) {
  const confirmed = writes.filter(({ outcome }) => outcome === 'confirmed').length;
  const last = writes.at(-1);
  const completion = last === undefined || (confirmed === 0 && last.outcome !== 'unknown')
    ? 'not-submitted'
    : confirmed === writes.length
      ? 'confirmed'
      : last.outcome === 'unknown'
        ? confirmed === 0 ? 'unknown' : 'partial-unknown'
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

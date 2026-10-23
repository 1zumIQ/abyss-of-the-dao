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

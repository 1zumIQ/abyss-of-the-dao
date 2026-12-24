import { readFailureKind } from '@daoyuan/effect-kit/failure-run';

import type { AuthDpopStorageFailure } from './ports';
import type { AuthAdapterFailure, AuthFailureStage } from './types';

/** A port that threw instead of answering: a bug, reported with its exception. */
export function unexpectedFailure(stage: AuthFailureStage, cause?: unknown): AuthAdapterFailure {
  return {
    kind: 'terminal',
    stage,
    reason: 'unexpected-http-status',
    status: 0,
    ...(cause === undefined ? {} : { diagnostics: { error: cause } }),
  };
}

/** What a credential store that could not answer means for auth; a bug in its code never reads as an unavailable store. */
export function storageFailure({ cause }: Partial<AuthDpopStorageFailure> = {}): AuthAdapterFailure {
  if (readFailureKind(cause) === 'defect') return unexpectedFailure('credential-storage', cause);
  return {
    kind: 'terminal',
    stage: 'credential-storage',
    reason: 'storage-unavailable',
    ...(cause === undefined ? {} : { diagnostics: { error: cause } }),
  };
}

export function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

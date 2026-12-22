import { CryptoOperationError } from '@daoyuan/crypto/errors';
import {
  isLocalSnapshotDecodeError,
  workshopPreviewFailureStageCodes,
  type WorkshopPreviewImportStage,
} from '@daoyuan/previewer/domain/errors';
import { LocalPreviewPackageContentInvariantError } from '@daoyuan/previewer/domain/package-release-content';
import { LocalPreviewProposalInvariantError } from '@daoyuan/previewer/domain/proposal';
import { ReleaseDocumentClosureHydrationError } from '@daoyuan/previewer/domain/release-document-closure';
import { LocalPreviewSolverFailureError } from '@daoyuan/previewer/domain/resolver/kernel';
import { RegistrySnapshotFreshnessError } from '@daoyuan/domain/registry/snapshot';
import type { WorkshopPreviewWorkerFailureReporter } from './failure-reporter';

import {
  mapLocalSnapshotDecodeErrorToWorkerFailure,
  type WorkshopPreviewWorkerFailure,
} from './protocol';
import { profileViolationForError } from './runtime-detail';
import { projectWorkshopWorkerException } from './worker-exception';

export class RegistryNotReadyError extends Error {}
export class RegistryAcceptanceError extends Error {
  constructor(options?: ErrorOptions) {
    super('Workshop Registry snapshot acceptance failed', options);
    this.name = 'RegistryAcceptanceError';
  }
}
export class SnapshotReadOnlyError extends Error {}
export class CardAnalysisError extends Error {}
export class PackageSelectionError extends Error {}
export class PresetOnlyPackageSelectionError extends PackageSelectionError {}
/** No verified original could be read for an entry the player asked to restore. */
export class OriginalUnavailableError extends PackageSelectionError {}
export class UndoUnavailableError extends Error {}
export class StaleActionCommitError extends Error {}

/** A message from the owning page that matches none of this Worker's protocols. */
export class WorkshopPreviewWorkerMessageError extends Error {
  constructor(options?: ErrorOptions) {
    super('Workshop preview Worker received a message that matches none of its protocols', options);
    this.name = 'WorkshopPreviewWorkerMessageError';
  }
}

/**
 * Builds the failure a Worker action reports for the error it threw, and
 * reports unexpected errors to observability.
 */
export function workshopPreviewWorkerActionFailure(
  error: unknown,
  context: Readonly<{
    stage: WorkshopPreviewImportStage | undefined;
    projectingResult: boolean;
    reportFailure: WorkshopPreviewWorkerFailureReporter;
  }>,
): WorkshopPreviewWorkerFailure {
  const { projectingResult } = context;
  // One predicate decides both the failure code and its numbers, so a
  // measured limit always arrives with the dimension that produced it. The
  // `profileViolation` fallback below is defensive: today every limit comes
  // from a closure hydration or the projection, which already carry a
  // stage, but a limit that escaped without one must not lose its numbers.
  const profileViolation = profileViolationForError(error);
  let failure = classifyWorkshopPreviewWorkerError(error);
  const stage = context.stage
    ?? (projectingResult || profileViolation !== null ? 'automatic-check' : undefined);
  if (stage !== undefined) {
    failure = {
      ...failure,
      diagnostic: {
        stage,
        ...(failure.category === 'internal' ? {
          code: projectingResult ? 'LOCAL_PREVIEW_PROJECTION_INVALID' as const
            : workshopPreviewFailureStageCodes[stage],
        } : {}),
        ...(profileViolation === null ? {} : { profileViolation }),
      },
    };
  }
  if (failure.category === 'internal' || failure.category === 'resolver' || failure.category === 'input') {
    const failureId = context.reportFailure(error, {
      subsystem: 'session',
      operation: 'preview_worker_action',
    });
    failure = {
      ...failure,
      ...(failureId ? { failureId } : {}),
      ...(error instanceof Error ? { exception: projectWorkshopWorkerException(error) } : {}),
      ...(error instanceof CryptoOperationError ? {
        crypto: { reason: error.reason, algorithm: error.algorithm, operation: error.operation },
      } : {}),
    };
  } else if (failure.code === 'REGISTRY_INVALID' && error instanceof Error) {
    failure = { ...failure, exception: projectWorkshopWorkerException(error) };
  }
  return failure;
}

function classifyWorkshopPreviewWorkerError(
  error: unknown,
): WorkshopPreviewWorkerFailure {
  if (profileViolationForError(error) !== null) {
    return { category: 'action', code: 'CLIENT_PROFILE_LIMIT_EXCEEDED', stage: null };
  }
  if (error instanceof RegistryNotReadyError) {
    return { category: 'registry', code: 'REGISTRY_NOT_READY', stage: null };
  }
  if (error instanceof RegistryAcceptanceError) {
    return { category: 'registry', code: 'REGISTRY_INVALID', stage: null };
  }
  if (error instanceof RegistrySnapshotFreshnessError) {
    return { category: 'lifecycle', code: 'SNAPSHOT_EXPIRED', stage: null };
  }
  if (error instanceof SnapshotReadOnlyError) {
    return { category: 'lifecycle', code: 'READ_ONLY', stage: null };
  }
  if (isLocalSnapshotDecodeError(error)) {
    return mapLocalSnapshotDecodeErrorToWorkerFailure(error);
  }
  if (error instanceof LocalPreviewSolverFailureError) {
    return {
      category: 'resolver',
      code: 'RESOLVER_FAILED',
      stage: error.stage,
    };
  }
  if (error instanceof CardAnalysisError) {
    return {
      category: 'action',
      code: 'CARD_ANALYSIS_INCOMPLETE',
      stage: null,
    };
  }
  if (error instanceof PresetOnlyPackageSelectionError) {
    return {
      category: 'action',
      code: 'PACKAGE_SELECTION_INVALID',
      stage: null,
      reason: 'preset-only-package',
    };
  }
  if (error instanceof OriginalUnavailableError) {
    return {
      category: 'action',
      code: 'PACKAGE_SELECTION_INVALID',
      stage: null,
      reason: 'original-unavailable',
    };
  }
  if (error instanceof PackageSelectionError) {
    return {
      category: 'action',
      code: 'PACKAGE_SELECTION_INVALID',
      stage: null,
    };
  }
  if (error instanceof LocalPreviewProposalInvariantError) {
    return error.code === 'RESOLUTION_RESULT_INVALID'
      || error.code === 'ACTION_ID_REUSED'
      ? { category: 'internal', code: 'INTERNAL', stage: null }
      : {
          category: 'action',
          code: 'PACKAGE_SELECTION_INVALID',
          stage: null,
        };
  }
  if (error instanceof LocalPreviewPackageContentInvariantError) {
    return error.code === 'ENTRY_UNKNOWN' || error.code === 'ENTRY_UNAVAILABLE'
      ? {
          category: 'action',
          code: 'PACKAGE_SELECTION_INVALID',
          stage: null,
        }
      : { category: 'internal', code: 'INTERNAL', stage: null };
  }
  if (error instanceof UndoUnavailableError) {
    return { category: 'action', code: 'UNDO_UNAVAILABLE', stage: null };
  }
  if (error instanceof StaleActionCommitError) {
    return { category: 'internal', code: 'INTERNAL', stage: null };
  }
  if (error instanceof ReleaseDocumentClosureHydrationError) {
    return {
      category: 'action',
      code: 'RELEASE_DOCUMENT_CLOSURE_INVALID',
      stage: null,
    };
  }
  return { category: 'internal', code: 'INTERNAL', stage: null };
}

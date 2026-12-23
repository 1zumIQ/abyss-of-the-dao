'use client';

import { readFailureFacts } from '@daoyuan/monitoring/failure-facts';
import { projectWorkshopError } from '@daoyuan/workshop-observability/browser-reporter';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import {
  localSnapshotDecodeErrorKindByCode,
  workshopPreviewFailureStageCodes,
  type LocalSnapshotDecodeErrorCode,
  type LocalSnapshotResourceViolation,
  type WorkshopPreviewImportStage,
} from '@daoyuan/previewer/domain/errors';
import {
  workshopTavernApplyPlanErrorCodeV1,
  workshopTavernApplyPlanRecoveryV1,
  type WorkshopTavernApplyEvidenceOmissionV1,
  type WorkshopTavernApplyPlanFailureEvidenceV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';

import { CryptoOperationError, type CryptoFailureReason } from '@daoyuan/crypto/errors';

import type {
  WorkshopPreviewWorkerFailure,
} from '@daoyuan/previewer/worker/protocol';
import {
  WorkshopLocalPreviewDetailCancelledError,
  WorkshopLocalPreviewDetailError,
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopTavernActionOutdatedError,
  WorkshopTavernApplyPlanError,
  WorkshopTavernSessionTerminatedError,
  WorkshopPrivateArtifactReadError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewWorkerProtocolError,
  WorkshopPreviewWorkerRuntimeError,
  WorkshopPreviewImportError,
  isReportableWorkshopPrivateArtifactFailure,
  isWorkshopPrivateArtifactResponseDetail,
  projectWorkshopPrivateArtifactFailure,
  type WorkshopPrivateArtifactReadStage,
  type WorkshopPreviewBootstrapStage,
  type WorkshopPreviewWorkerRuntimeStage,
} from '@daoyuan/previewer/workshop/client/errors';
import type { LocalPreviewProfileViolationV1 } from '@daoyuan/previewer/view-model';
import type { SanitizedWorkshopError, WorkshopFailureOutcome } from '@daoyuan/workshop-observability/failure/contract';
import {
  WorkshopRegistrySnapshotUnavailableError,
  type WorkshopRegistrySnapshotFailureReason,
} from '@daoyuan/domain/registry/consumer-failure';

import {
  workshopPreviewTextMessage as text,
  type WorkshopPreviewUiMessage,
} from './failure-messages';

type WorkshopPreviewFailureCategory =
  WorkshopPreviewWorkerFailure['category'];

type WorkshopPreviewUiErrorCode =
  | `WORKSHOP_PRIVATE_ARTIFACT_${string}`
  | LocalSnapshotDecodeErrorCode
  | 'artifact-permission-denied'
  | 'artifact-release-unavailable'
  | 'artifact-rate-limited'
  | 'artifact-download-expired'
  | 'browser-unsupported'
  | 'preset-only-package'
  | 'original-unavailable'
  | 'card-invalid'
  | 'registry-unavailable'
  | 'snapshot-expired'
  | 'session-ended'
  | 'check-incomplete'
  | 'check-engine-unavailable'
  | 'check-engine-failed'
  | 'artifact-authorization-required'
  | 'artifact-unavailable'
  | 'artifact-invalid'
  | 'verification-unavailable'
  | 'tavern-plan-invalid'
  | 'tavern-baseline-refresh-required';

type WorkshopPreviewFailureStage =
  | WorkshopPreviewImportStage
  | WorkshopPrivateArtifactReadStage
  | LocalSnapshotResourceViolation['stage']
  | WorkshopPreviewBootstrapStage
  | WorkshopPreviewWorkerRuntimeStage
  | Extract<
    WorkshopPreviewWorkerFailure,
    { category: 'resolver' }
  >['stage'];

export type WorkshopPreviewUiError = Readonly<{
  /** The stable UI presentation key; `details` carry the diagnostic one. */
  code: WorkshopPreviewUiErrorCode;
  /** The ID the failure already has: its server response's or its Worker record's. */
  failureId?: string | null;
  status?: number | null;
  retryAfterMilliseconds?: number | null;
  resourceViolation?: LocalSnapshotResourceViolation;
  profileViolation?: LocalPreviewProfileViolationV1;
  /** Public package and entry IDs of the rejected content, when known. */
  packageId?: string;
  entryId?: string | null;
  /** Local-only comparison facts; the Sentry event receives them via the Error. */
  evidence?: WorkshopTavernApplyPlanFailureEvidenceV1;
  /** Evidence the owner omitted because it failed its schema. */
  evidenceOmission?: WorkshopTavernApplyEvidenceOmissionV1;
  category: WorkshopPreviewFailureCategory;
  message: WorkshopPreviewUiMessage;
  retryable: boolean;
  stage: WorkshopPreviewFailureStage | null;
  /** The copyable facts of the failure, read from the record its event carries. */
  details?: WorkshopFailureDetailsData;
}>;

type WorkshopPreviewFailureUiTarget = 'registry' | 'action';

export type WorkshopPreviewFailureUi = Readonly<{
  target: WorkshopPreviewFailureUiTarget;
  error: WorkshopPreviewUiError;
}>;

type WorkshopPreviewFailureDisposition = Readonly<{
  ui: WorkshopPreviewFailureUi | null;
  report: Readonly<{
    /** The error the event is sent as: the failure itself, without a wrapper that only presents it. */
    error: Error;
    projection: SanitizedWorkshopError;
    /** Set only when the failure itself establishes the Tavern state outcome. */
    outcome?: WorkshopFailureOutcome;
  }> | null;
}>;

export const WORKSHOP_PREVIEW_UI_ERRORS = Object.freeze({
  presetOnlyPackage: Object.freeze({
    code: 'preset-only-package',
    category: 'action',
    message: text('presetOnlyPackage'),
    retryable: false,
    stage: null,
  }),
  originalUnavailable: Object.freeze({
    code: 'original-unavailable',
    category: 'action',
    message: text('originalUnavailable'),
    retryable: true,
    stage: null,
  }),
  cardInvalid: Object.freeze({
    code: 'card-invalid',
    category: 'input',
    message: text('cardInvalid'),
    retryable: true,
    stage: null,
  }),
  registryUnavailable: Object.freeze({
    code: 'registry-unavailable',
    category: 'registry',
    message: Object.freeze({ kind: 'registry', reason: null }),
    retryable: true,
    stage: null,
  }),
  snapshotExpired: Object.freeze({
    code: 'snapshot-expired',
    category: 'lifecycle',
    message: text('snapshotExpired'),
    retryable: false,
    stage: null,
  }),
  sessionEnded: Object.freeze({
    code: 'session-ended',
    category: 'lifecycle',
    message: text('sessionEnded'),
    retryable: false,
    stage: null,
  }),
  checkIncomplete: Object.freeze({
    code: 'check-incomplete',
    category: 'action',
    message: text('checkIncomplete'),
    retryable: true,
    stage: null,
  }),
  checkEngineUnavailable: Object.freeze({
    code: 'check-engine-unavailable',
    category: 'resolver',
    message: text('checkEngineUnavailable'),
    retryable: true,
    stage: null,
  }),
  checkEngineFailed: Object.freeze({
    code: 'check-engine-failed',
    category: 'resolver',
    message: text('checkEngineFailed'),
    retryable: true,
    stage: null,
  }),
  artifactAuthorizationRequired: Object.freeze({
    code: 'artifact-authorization-required',
    category: 'action',
    message: text('artifact.authorizationRequired'),
    retryable: true,
    stage: null,
  }),
  artifactUnavailable: Object.freeze({
    code: 'artifact-unavailable',
    category: 'registry',
    message: text('artifact.unavailable'),
    retryable: true,
    stage: null,
  }),
  artifactInvalid: Object.freeze({
    code: 'artifact-invalid',
    category: 'registry',
    message: text('artifact.invalid'),
    retryable: true,
    stage: null,
  }),
  tavernPlanInvalid: Object.freeze({
    code: 'tavern-plan-invalid',
    category: 'action',
    message: text('tavernPlanInvalid'),
    retryable: true,
    stage: null,
  }),
  tavernBaselineRefreshRequired: Object.freeze({
    code: 'tavern-baseline-refresh-required',
    category: 'action',
    message: text('tavernBaselineRefreshRequired'),
    retryable: true,
    stage: null,
  }),
} satisfies Record<string, WorkshopPreviewUiError>);

/** A failure no owner classified; its record keeps the exception's own grouping. */
const UNEXPECTED_FAILURE_CODE = 'WORKSHOP_PREVIEW_UNEXPECTED';

const unavailableSolverStages = new Set<WorkshopPreviewFailureStage>([
  'worker-construction',
  'worker-load',
  'wasm-initialization',
]);

/**
 * A missing engine feature is deterministic: the notice names the features so
 * the copyable diagnostic and the remote event carry the same compatibility fact.
 */
function browserUnsupportedPresentation(
  missingCapabilities: readonly string[],
): WorkshopPreviewUiError {
  return Object.freeze({
    code: 'browser-unsupported',
    category: 'internal',
    message: text('browserUnsupported', { capabilities: missingCapabilities.join(', ') }),
    retryable: false,
    stage: 'browser-capabilities',
  });
}

function presentationForBootstrapStage(
  stage: WorkshopPreviewBootstrapStage,
): WorkshopPreviewUiError {
  if (unavailableSolverStages.has(stage)) {
    return WORKSHOP_PREVIEW_UI_ERRORS.checkEngineUnavailable;
  }
  if (stage === 'worker-communication' || stage === 'worker-runtime') {
    return WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed;
  }
  return WORKSHOP_PREVIEW_UI_ERRORS.checkIncomplete;
}

function withFailure(
  presentation: WorkshopPreviewUiError,
  input: Readonly<{
    category?: WorkshopPreviewFailureCategory;
    message?: WorkshopPreviewUiMessage;
    retryable?: boolean;
    stage?: WorkshopPreviewFailureStage | null;
    failureId?: string | null;
    status?: number | null;
    retryAfterMilliseconds?: number | null;
  }>,
): WorkshopPreviewUiError {
  return Object.freeze({ ...presentation, ...input });
}

function registryFailurePresentation(
  reason: WorkshopRegistrySnapshotFailureReason | null,
): WorkshopPreviewUiError {
  return withFailure(WORKSHOP_PREVIEW_UI_ERRORS.registryUnavailable, {
    message: Object.freeze({ kind: 'registry', reason }),
  });
}

function inputFailurePresentation(
  failure: Extract<WorkshopPreviewWorkerFailure, { category: 'input' }>,
): WorkshopPreviewUiError {
  if (!failure.reason) return WORKSHOP_PREVIEW_UI_ERRORS.cardInvalid;
  const violation = failure.resourceViolation;
  return Object.freeze({
    code: failure.reason,
    category: 'input',
    message: Object.freeze({
      kind: 'input',
      reason: failure.reason,
      resourceViolation: violation ?? null,
    }),
    retryable: localSnapshotDecodeErrorKindByCode[failure.reason] === 'io',
    stage: violation?.stage ?? null,
    ...(violation ? { resourceViolation: violation } : {}),
  });
}

/** A profile limit is deterministic, so it is never retryable. */
function profileViolationPresentation(
  violation: LocalPreviewProfileViolationV1,
): WorkshopPreviewUiError {
  return Object.freeze({
    code: WORKSHOP_PREVIEW_UI_ERRORS.checkIncomplete.code,
    category: 'action',
    message: Object.freeze({ kind: 'profile-limit', violation }),
    retryable: false,
    stage: null,
    profileViolation: violation,
  });
}

function presentationForWorkerFailure(
  failure: WorkshopPreviewWorkerFailure,
  registryFailureReason: WorkshopRegistrySnapshotFailureReason | null = null,
): WorkshopPreviewUiError {
  if (failure.category === 'action' && failure.reason === 'preset-only-package') {
    return WORKSHOP_PREVIEW_UI_ERRORS.presetOnlyPackage;
  }
  if (failure.category === 'action'
    && (failure.reason === 'original-unavailable' || failure.reason === 'original-unreachable')) {
    return WORKSHOP_PREVIEW_UI_ERRORS.originalUnavailable;
  }
  if (
    failure.category === 'action'
    && failure.code === 'CLIENT_PROFILE_LIMIT_EXCEEDED'
    && failure.diagnostic?.profileViolation
  ) {
    return profileViolationPresentation(failure.diagnostic.profileViolation);
  }
  if (failure.category === 'input') {
    return inputFailurePresentation(failure);
  }
  if (failure.category === 'registry') {
    return registryFailurePresentation(registryFailureReason);
  }
  if (failure.category === 'lifecycle') {
    return WORKSHOP_PREVIEW_UI_ERRORS.snapshotExpired;
  }
  if (failure.category === 'resolver') {
    const presentation = unavailableSolverStages.has(failure.stage)
      ? WORKSHOP_PREVIEW_UI_ERRORS.checkEngineUnavailable
      : WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed;
    return withFailure(presentation, { stage: failure.stage });
  }
  if (failure.category === 'internal') {
    return withFailure(WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed, {
      category: 'internal',
    });
  }
  return WORKSHOP_PREVIEW_UI_ERRORS.checkIncomplete;
}

// Directory, installation and character verification share one browser-crypto copy.
function verificationUnavailable(reason: CryptoFailureReason): WorkshopPreviewUiError {
  return {
    code: 'verification-unavailable',
    category: 'action',
    message: Object.freeze({ kind: 'registry', reason }),
    retryable: reason === 'CRYPTO_OPERATION_FAILED',
    stage: null,
  };
}

/**
 * A failure that is reported as what its error states. `code`, `reason` and
 * `stage` are given only where this policy knows more than the error.
 */
function reportableDisposition(
  error: Error,
  presentation: WorkshopPreviewUiError,
  options: Readonly<{
    target?: WorkshopPreviewFailureUiTarget;
    code?: string | undefined;
    reason?: string;
    stage?: WorkshopPreviewFailureStage | null | undefined;
    outcome?: WorkshopFailureOutcome;
  }> = {},
): WorkshopPreviewFailureDisposition {
  const phase = options.stage ?? readFailureFacts(error)?.stage ?? presentation.stage;
  return Object.freeze({
    ui: Object.freeze({ target: options.target ?? 'action', error: presentation }),
    report: Object.freeze({
      error,
      projection: Object.freeze({
        ...projectWorkshopError(error),
        ...(options.code === undefined ? {} : { code: options.code }),
        ...(options.reason === undefined ? {} : { reason: options.reason }),
        classification: presentation.category,
        ...(phase === null ? {} : { phase }),
      }),
      ...(options.outcome === undefined ? {} : { outcome: options.outcome }),
    }),
  });
}

function uiOnlyDisposition(
  error: WorkshopPreviewUiError,
  target: WorkshopPreviewFailureUiTarget = 'action',
): WorkshopPreviewFailureDisposition {
  return Object.freeze({
    ui: Object.freeze({ target, error }),
    report: null,
  });
}

function dispositionForWorkerFailure(
  error: WorkshopPreviewWorkerActionError,
): WorkshopPreviewFailureDisposition {
  const failure = error.failure;
  const presentation = withFailure(
    failure.crypto ? verificationUnavailable(failure.crypto.reason) : presentationForWorkerFailure(failure),
    {
      failureId: error.failureId,
      ...(failure.diagnostic ? { stage: failure.diagnostic.stage } : {}),
    },
  );
  return failure.category === 'resolver'
    || failure.category === 'internal'
    || (failure.code === 'RELEASE_DOCUMENT_CLOSURE_INVALID' && error.cause !== undefined)
    ? reportableDisposition(error, presentation)
    : uiOnlyDisposition(presentation, failure.category === 'registry' ? 'registry' : 'action');
}

export function classifyWorkshopPreviewFailure(
  error: unknown,
): WorkshopPreviewFailureDisposition {
  if (error instanceof WorkshopPreviewImportError) {
    const disposition = classifyWorkshopPreviewFailure(error.cause);
    if (disposition.ui === null) return disposition;
    const workerDiagnostic = error.cause instanceof WorkshopPreviewWorkerActionError
      ? error.cause.failure.diagnostic : undefined;
    const stage = workerDiagnostic?.stage ?? error.stage;
    const projection = disposition.report?.projection;
    return {
      ui: { ...disposition.ui, error: { ...disposition.ui.error, stage } },
      report: disposition.report === null || projection === undefined ? null : {
        ...disposition.report,
        projection: {
          ...projection,
          phase: stage,
          // The import step says more than a failure nothing else classified.
          ...(projection.code === 'INTERNAL' || projection.code === UNEXPECTED_FAILURE_CODE
            ? { code: workshopPreviewFailureStageCodes[stage] } : {}),
        },
      },
    };
  }
  if (error instanceof CryptoOperationError) {
    return reportableDisposition(error, verificationUnavailable(error.reason));
  }
  if (error instanceof WorkshopPreviewActionSupersededError || error instanceof WorkshopLocalPreviewDetailCancelledError) {
    return Object.freeze({ ui: null, report: null });
  }
  if (error instanceof WorkshopTavernActionOutdatedError) {
    return uiOnlyDisposition(WORKSHOP_PREVIEW_UI_ERRORS.checkIncomplete);
  }
  if (error instanceof WorkshopLocalPreviewDetailError) {
    const presentation = withFailure(WORKSHOP_PREVIEW_UI_ERRORS.checkIncomplete, { failureId: error.failureId });
    // Only an unexpected failure has a Worker record; the other codes describe the selection.
    return error.workerCode === 'INTERNAL' ? reportableDisposition(error, presentation) : uiOnlyDisposition(presentation);
  }
  if (error instanceof WorkshopPreviewWorkerActionError) {
    return dispositionForWorkerFailure(error);
  }
  if (
    error instanceof WorkshopPreviewBootstrapError
    && error.stage === 'browser-capabilities'
  ) {
    return reportableDisposition(error, browserUnsupportedPresentation(error.missingCapabilities));
  }
  if (error instanceof WorkshopPreviewBootstrapError) {
    const registryFailure = error.stage === 'registry-load'
      || error.workerFailure?.category === 'registry'
      || error.workerFailure?.code === 'SNAPSHOT_EXPIRED';
    const workerPresentation = error.workerFailure === null
      ? null
      : presentationForWorkerFailure(
        error.workerFailure,
        error.registryFailureReason,
      );
    const base = registryFailure
      ? registryFailurePresentation(error.registryFailureReason)
      : workerPresentation ?? presentationForBootstrapStage(error.stage);
    const presentation = withFailure(base, {
      category: registryFailure
        ? 'registry'
        : workerPresentation?.category
        ?? (base.category === 'resolver' ? 'resolver' : 'internal'),
      retryable: error.retryable,
      stage: error.workerFailure?.stage ?? error.stage,
      ...(error.failureId ? { failureId: error.failureId } : {}),
    });
    if (error.reportedByServer) {
      return uiOnlyDisposition(presentation, registryFailure ? 'registry' : 'action');
    }
    const target = registryFailure ? 'registry' : 'action';
    // The Registry owner already reported this failure: it is the same event,
    // with the facts the snapshot error states.
    if (error.stage === 'registry-load' && error.cause instanceof WorkshopRegistrySnapshotUnavailableError) {
      return reportableDisposition(error.cause, presentation, { target });
    }
    return reportableDisposition(error, presentation, {
      target,
      // The Worker's own diagnosis says more than that its bootstrap failed.
      code: registryFailure ? error.workerFailure?.code : undefined,
      stage: error.workerFailure?.stage,
    });
  }
  if (error instanceof WorkshopPreviewWorkerRuntimeError) {
    const presentation = withFailure(presentationForBootstrapStage(error.stage), { stage: error.stage });
    return reportableDisposition(error, presentation);
  }
  if (error instanceof WorkshopTavernApplyPlanError) {
    if (error.workerCode !== 'plan-invalid') {
      return uiOnlyDisposition(WORKSHOP_PREVIEW_UI_ERRORS.checkIncomplete);
    }
    const reason = error.workerReason ?? 'plan-contract-invalid';
    const internal = reason === 'plan-contract-invalid';
    const next = internal ? null : workshopTavernApplyPlanRecoveryV1(reason);
    // The notice names the same reason and subject as the preflight overlay,
    // and offers a retry only when a new check can load what was missing.
    const presentation = next === null
      ? withFailure(WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed, {
        category: 'internal',
      })
      : withFailure(WORKSHOP_PREVIEW_UI_ERRORS.tavernPlanInvalid, {
        retryable: next === 'recheck',
        message: Object.freeze({
          kind: 'tavern-plan-rejection',
          reason,
          packageId: error.subject?.packageId ?? null,
          entryId: error.subject?.entryId ?? null,
          next,
        }),
      });
    return reportableDisposition(
      error,
      Object.freeze({
        ...presentation,
        // An unexpected Worker failure keeps the ID of the Worker's own record.
        ...(error.failureId === null ? {} : { failureId: error.failureId }),
        ...(error.subject === null
          ? {}
          : { packageId: error.subject.packageId, entryId: error.subject.entryId }),
        ...(error.evidence === null ? {} : { evidence: error.evidence }),
        ...(error.evidenceOmission === null ? {} : { evidenceOmission: error.evidenceOmission }),
      }),
      // A rejected plan is never sent to Tavern.
      { code: workshopTavernApplyPlanErrorCodeV1(reason), reason, outcome: 'not_submitted' },
    );
  }
  if (error instanceof WorkshopPrivateArtifactReadError) {
    const retryAfterSeconds = error.retryAfterMilliseconds !== null && error.retryAfterMilliseconds > 0
      ? Math.ceil(error.retryAfterMilliseconds / 1_000).toLocaleString('en-US')
      : null;
    const recoverable = {
      'authorization-required': WORKSHOP_PREVIEW_UI_ERRORS.artifactAuthorizationRequired,
      'permission-denied': {
        code: 'artifact-permission-denied', category: 'action', retryable: false, stage: null,
        message: text('artifact.permissionDenied'),
      },
      'release-unavailable': {
        code: 'artifact-release-unavailable', category: 'registry', retryable: false, stage: null,
        message: text('artifact.releaseUnavailable'),
      },
      'rate-limited': {
        code: 'artifact-rate-limited', category: 'action', retryable: true, stage: null,
        message: retryAfterSeconds === null
          ? text('artifact.rateLimited')
          : text('artifact.rateLimitedWait', { seconds: retryAfterSeconds }),
      },
      'download-expired': {
        code: 'artifact-download-expired', category: 'action', retryable: true, stage: null,
        message: text('artifact.downloadExpired'),
      },
      'temporarily-unavailable': {
        ...WORKSHOP_PREVIEW_UI_ERRORS.artifactUnavailable,
        message: retryAfterSeconds === null
          ? text('artifact.unavailable')
          : text('artifact.unavailableWait', { seconds: retryAfterSeconds }),
      },
      'verification-failed': WORKSHOP_PREVIEW_UI_ERRORS.artifactInvalid,
    } satisfies Record<typeof error.reason, WorkshopPreviewUiError>;
    const artifactPresentation = recoverable[error.reason];
    const presentation = withFailure({
      ...artifactPresentation,
      ...(error.detail && error.detail !== 'http' ? { code: error.code } : {}),
      ...(error.reason === 'verification-failed' && isWorkshopPrivateArtifactResponseDetail(error.detail)
        ? { message: text(`artifact.verification.${error.detail}`) } : {}),
    }, {
      stage: error.stage,
      failureId: error.failureId,
      status: error.status,
      retryAfterMilliseconds: error.retryAfterMilliseconds,
    });
    if (error.reportedByServer || !isReportableWorkshopPrivateArtifactFailure(error)) {
      return uiOnlyDisposition(presentation);
    }
    return {
      ui: { target: 'action', error: presentation },
      report: { error, projection: projectWorkshopPrivateArtifactFailure(error) },
    };
  }
  if (error instanceof WorkshopPreviewWorkerProtocolError) {
    const presentation = withFailure(
      WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed,
      { category: 'internal', stage: 'worker-communication' },
    );
    return reportableDisposition(error, presentation);
  }
  if (
    error instanceof WorkshopPreviewSessionTerminatedError
    || error instanceof WorkshopTavernSessionTerminatedError
  ) {
    return uiOnlyDisposition(WORKSHOP_PREVIEW_UI_ERRORS.sessionEnded);
  }
  const presentation = withFailure(
    WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed,
    { category: 'internal' },
  );
  return reportableDisposition(
    // An unknown defect keeps its own exception, by which Sentry groups it.
    error instanceof Error ? error : new Error('Unexpected Workshop preview failure', { cause: error }),
    presentation,
    // An error that states its facts, such as a page part that did not load, is not unexpected.
    { code: readFailureFacts(error) === undefined ? UNEXPECTED_FAILURE_CODE : undefined },
  );
}

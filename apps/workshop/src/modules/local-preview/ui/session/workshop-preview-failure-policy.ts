import {
  localSnapshotDecodeErrorKindByCode,
  workshopPreviewFailureStageCodes,
  type LocalSnapshotDecodeErrorCode,
  type LocalSnapshotResourceViolation,
  type WorkshopPreviewImportStage,
} from '@/modules/local-preview/domain/errors';

import { WorkshopCryptoError } from '@daoyuan/catalog/embed/protocol/workshop-crypto';
import { presentWorkshopCryptoFailure } from '@/platform/browser-crypto-presentation';

import type {
  WorkshopPreviewWorkerFailure,
} from '@/modules/local-preview/worker/protocol';
import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopTavernApplyPlanError,
  WorkshopTavernSessionTerminatedError,
  WorkshopPrivateArtifactReadError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewWorkerProtocolError,
  WorkshopPreviewWorkerRuntimeError,
  WorkshopPreviewImportError,
  type WorkshopPrivateArtifactReadStage,
  type WorkshopPreviewBootstrapStage,
  type WorkshopPreviewWorkerRuntimeStage,
} from '@/modules/local-preview/client/workshop-preview-errors';
import {
  localPreviewAnalysisPresentationV1,
  type LocalPreviewProfileViolationV1,
} from '@/modules/local-preview/ui/view-model';
import type {
  WorkshopRegistrySnapshotFailureReason,
} from '@/modules/registry/client';
import {
  presentWorkshopRegistryFailure,
} from '@/modules/registry/ui/client/registry-failure-presentation';

export type WorkshopPreviewFailureCategory =
  WorkshopPreviewWorkerFailure['category'];

export type WorkshopPreviewUiErrorCode =
  | `WORKSHOP_PRIVATE_ARTIFACT_${string}`
  | LocalSnapshotDecodeErrorCode
  | 'artifact-permission-denied'
  | 'artifact-release-unavailable'
  | 'artifact-rate-limited'
  | 'artifact-download-expired'
  | 'preset-only-package'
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

export type WorkshopPreviewFailureStage =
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
  code: WorkshopPreviewUiErrorCode;
  /** Audited diagnostic identity, separate from the stable UI presentation key. */
  diagnosticCode?: string;
  failureId?: string | null;
  status?: number | null;
  retryAfterMilliseconds?: number | null;
  resourceViolation?: LocalSnapshotResourceViolation;
  profileViolation?: LocalPreviewProfileViolationV1;
  category: WorkshopPreviewFailureCategory;
  message: string;
  retryable: boolean;
  stage: WorkshopPreviewFailureStage | null;
}>;

export type WorkshopPreviewFailureUiTarget = 'registry' | 'action';

export type WorkshopPreviewFailureUi = Readonly<{
  target: WorkshopPreviewFailureUiTarget;
  error: WorkshopPreviewUiError;
}>;

export type WorkshopPreviewFailureDisposition = Readonly<{
  ui: WorkshopPreviewFailureUi | null;
  report: Readonly<{
    error: Error;
    projection: Readonly<{
      kind: 'WorkshopPreviewFailure';
      code: string;
      reason?: WorkshopRegistrySnapshotFailureReason;
      classification: WorkshopPreviewFailureCategory;
      phase?: WorkshopPreviewFailureStage;
      retryable: boolean;
    }>;
  }> | null;
}>;

const CHECK_INCOMPLETE_PRESENTATION =
  localPreviewAnalysisPresentationV1['check-incomplete'];
const UNKNOWN_REGISTRY_PRESENTATION = presentWorkshopRegistryFailure(null);

export const WORKSHOP_PREVIEW_UI_ERRORS = Object.freeze({
  presetOnlyPackage: Object.freeze({
    code: 'preset-only-package',
    category: 'action',
    message: "This package only contains opening presets. Select them in the opening creator; installation is unnecessary.",
    retryable: false,
    stage: null,
  }),
  cardInvalid: Object.freeze({
    code: 'card-invalid',
    category: 'input',
    message: "The character card could not be imported. Check that the file is complete, or export a fresh JSON file from Tavern and select it.",
    retryable: true,
    stage: null,
  }),
  registryUnavailable: Object.freeze({
    code: 'registry-unavailable',
    category: 'registry',
    message: `${UNKNOWN_REGISTRY_PRESENTATION.title}。${UNKNOWN_REGISTRY_PRESENTATION.description}`,
    retryable: true,
    stage: null,
  }),
  snapshotExpired: Object.freeze({
    code: 'snapshot-expired',
    category: 'lifecycle',
    message: "This preview expired. Refresh the page and retry.",
    retryable: false,
    stage: null,
  }),
  sessionEnded: Object.freeze({
    code: 'session-ended',
    category: 'lifecycle',
    message: "This preview ended. Refresh the page and retry.",
    retryable: false,
    stage: null,
  }),
  checkIncomplete: Object.freeze({
    code: 'check-incomplete',
    category: 'action',
    message: `${CHECK_INCOMPLETE_PRESENTATION.title}，${CHECK_INCOMPLETE_PRESENTATION.description}`,
    retryable: true,
    stage: null,
  }),
  checkEngineUnavailable: Object.freeze({
    code: 'check-engine-unavailable',
    category: 'resolver',
    message: "The automatic check engine could not load. Retry, then refresh the page if it still fails.",
    retryable: true,
    stage: null,
  }),
  checkEngineFailed: Object.freeze({
    code: 'check-engine-failed',
    category: 'resolver',
    message: "The automatic check engine failed. This adjustment was not applied; retry.",
    retryable: true,
    stage: null,
  }),
  artifactAuthorizationRequired: Object.freeze({
    code: 'artifact-authorization-required',
    category: 'action',
    message: "Your login session expired. Nothing was applied; sign in again and retry.",
    retryable: true,
    stage: null,
  }),
  artifactUnavailable: Object.freeze({
    code: 'artifact-unavailable',
    category: 'registry',
    message: "Installation content is temporarily unavailable. Nothing was applied; retry later.",
    retryable: true,
    stage: null,
  }),
  artifactInvalid: Object.freeze({
    code: 'artifact-invalid',
    category: 'registry',
    message: "Installation content failed validation. Nothing was applied; read it again and retry.",
    retryable: true,
    stage: null,
  }),
  tavernPlanInvalid: Object.freeze({
    code: 'tavern-plan-invalid',
    category: 'action',
    message: "The character card entries to change cannot be identified. Read the current character again and check for duplicate or changed entries.",
    retryable: true,
    stage: null,
  }),
  tavernBaselineRefreshRequired: Object.freeze({
    code: 'tavern-baseline-refresh-required',
    category: 'action',
    message: "Applied to Tavern, but the resulting state could not be loaded. Read the current character again.",
    retryable: true,
    stage: null,
  }),
} satisfies Record<string, WorkshopPreviewUiError>);

const unavailableSolverStages = new Set<WorkshopPreviewFailureStage>([
  'worker-construction',
  'worker-load',
  'wasm-initialization',
]);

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

function isSolverBootstrapStage(stage: WorkshopPreviewBootstrapStage): boolean {
  return stage === 'worker-construction'
    || stage === 'worker-load'
    || stage === 'worker-runtime'
    || stage === 'worker-communication';
}

function withFailure(
  presentation: WorkshopPreviewUiError,
  input: Readonly<{
    category?: WorkshopPreviewFailureCategory;
    message?: string;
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
  const presentation = presentWorkshopRegistryFailure(reason);
  return withFailure(WORKSHOP_PREVIEW_UI_ERRORS.registryUnavailable, {
    message: `${presentation.title}。${presentation.description}`,
  });
}

const inputFailureMessages: Record<LocalSnapshotDecodeErrorCode, string> = {
  LOCAL_SNAPSHOT_FILE_INVALID: "The selected file is not recognized. Select a character card JSON file exported from Tavern.",
  LOCAL_SNAPSHOT_FILE_READ_FAILED: "File reading did not finish. Check that the file is accessible and select it again.",
  LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED: "The character card file is too large. Reduce its content and export it again.",
  LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED: "The loaded character card content is too large. Reduce its content and export it again.",
  LOCAL_SNAPSHOT_INVALID_UTF8: "The file encoding is unreadable. Save it as UTF-8 or export a fresh JSON file from Tavern.",
  LOCAL_SNAPSHOT_INVALID_JSON: "The file is incomplete or invalid JSON, or contains duplicate fields. Export the character card again from Tavern and select it.",
  LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED: "Character card content is nested too deeply. Simplify it and export it again.",
  LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED: "The character card contains too much content. Remove unnecessary content and export it again.",
  LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED: "A text segment in the character card is too long. Shorten it and export the card again.",
  LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED: "The character card contains too many worldbook and regex entries. Remove unnecessary entries and export it again.",
  LOCAL_SNAPSHOT_CARD_INVALID: "The file does not match the character card format. Select a character card JSON file exported from Tavern.",
};

function inputFailurePresentation(
  failure: Extract<WorkshopPreviewWorkerFailure, { category: 'input' }>,
): WorkshopPreviewUiError {
  if (!failure.reason) return WORKSHOP_PREVIEW_UI_ERRORS.cardInvalid;
  const violation = failure.resourceViolation;
  const names: Record<LocalSnapshotResourceViolation['resource'], string> = {
    'utf8-bytes': "File bytes",
    'json-depth': "Nesting depth",
    'local-entries': "Total worldbook and regex entries",
    'json-nodes': "Content items",
    'string-utf8-bytes': "Text segment bytes",
  };
  const bound = violation
    ? `Limit: ${names[violation.resource]} ${violation.limit.toLocaleString('en-US')}; detected ${violation.actual.toLocaleString('en-US')}.`
    : '';
  return Object.freeze({
    code: failure.reason,
    category: 'input',
    message: `${inputFailureMessages[failure.reason]}${bound}`,
    retryable: localSnapshotDecodeErrorKindByCode[failure.reason] === 'io',
    stage: violation?.stage ?? null,
    ...(violation ? { resourceViolation: violation } : {}),
  });
}

/**
 * User-facing names for the dimensions a check can report. The map is
 * exhaustive over the reported dimension set, so a budget cannot be reported
 * without a name a user can read, and an unreachable dimension cannot linger.
 */
const profileBudgetLabels: Record<
  LocalPreviewProfileViolationV1['budget'],
  string
> = {
  releases: "Installed extensions",
  entries: "Content entries",
  releaseDocumentBytes: "Installation content size",
  graphNodes: "Extensions and components",
  graphRelationFactsPerSide: "Dependency and conflict relations",
  packageSelections: "Installation manifest entries",
  diffEntryItems: "Changed entries",
};

function formatProfileBudgetValue(
  budget: LocalPreviewProfileViolationV1['budget'],
  value: number,
): string {
  return budget === 'releaseDocumentBytes'
    ? `${Math.ceil(value / (1_024 * 1_024)).toLocaleString('en-US')} MiB`
    : value.toLocaleString('en-US');
}

/**
 * A profile limit is a deterministic capacity fact: the copy names the budget
 * and the numbers, and never invites a retry that cannot succeed.
 */
function profileViolationPresentation(
  violation: LocalPreviewProfileViolationV1,
): WorkshopPreviewUiError {
  const label = profileBudgetLabels[violation.budget];
  return Object.freeze({
    code: WORKSHOP_PREVIEW_UI_ERRORS.checkIncomplete.code,
    category: 'action',
    message: `Too much content: ${label} reached ${formatProfileBudgetValue(violation.budget, violation.actual)}`
      + `(limit ${formatProfileBudgetValue(violation.budget, violation.limit)}).`
      + "Reduce installed extensions or content and check again.",
    retryable: false,
    stage: null,
    profileViolation: violation,
  });
}

function presentationForWorkerFailure(
  failure: WorkshopPreviewWorkerFailure,
  registryFailureReason: WorkshopRegistrySnapshotFailureReason | null = null,
): WorkshopPreviewUiError {
  if (
    failure.category === 'action'
    && failure.code === 'PACKAGE_SELECTION_INVALID'
    && failure.reason === 'preset-only-package'
  ) {
    return WORKSHOP_PREVIEW_UI_ERRORS.presetOnlyPackage;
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

function reportableDisposition(
  error: Error,
  presentation: WorkshopPreviewUiError,
  code: string,
  options: Readonly<{
    target?: WorkshopPreviewFailureUiTarget;
    reason?: WorkshopRegistrySnapshotFailureReason | null;
  }> = {},
): WorkshopPreviewFailureDisposition {
  const projection = Object.freeze({
    kind: 'WorkshopPreviewFailure',
    code,
    ...(options.reason === undefined || options.reason === null
      ? {}
      : { reason: options.reason }),
    classification: presentation.category,
    ...(presentation.stage === null ? {} : { phase: presentation.stage }),
    retryable: presentation.retryable,
  });
  return Object.freeze({
    ui: Object.freeze({
      target: options.target ?? 'action',
      error: { ...presentation, diagnosticCode: code },
    }),
    report: Object.freeze({ error, projection }),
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
  const diagnosticCode = failure.diagnostic?.code
    ?? (failure.category === 'input' ? failure.reason ?? failure.code : failure.code);
  const presentation = {
    ...withFailure(presentationForWorkerFailure(failure), {
      failureId: error.failureId,
      ...(failure.diagnostic ? { stage: failure.diagnostic.stage } : {}),
    }),
    diagnosticCode,
  };
  return error.failure.category === 'resolver'
    || error.failure.category === 'internal'
    ? reportableDisposition(error, presentation, diagnosticCode)
    : uiOnlyDisposition(
      presentation,
      error.failure.category === 'registry' ? 'registry' : 'action',
    );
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
    const code = disposition.ui.error.diagnosticCode ?? disposition.ui.error.code;
    const diagnosticCode = code === 'INTERNAL' || code === 'WORKSHOP_PREVIEW_UNEXPECTED'
      ? workshopPreviewFailureStageCodes[stage] : code;
    return {
      ui: { ...disposition.ui, error: { ...disposition.ui.error, stage, diagnosticCode } },
      report: disposition.report === null ? null : {
        ...disposition.report,
        projection: { ...disposition.report.projection, code: diagnosticCode, phase: stage },
      },
    };
  }
  if (error instanceof WorkshopCryptoError) {
    const presentation = presentWorkshopCryptoFailure(error.reason);
    return reportableDisposition(error, {
      code: 'verification-unavailable',
      category: 'action',
      message: `${presentation.title}。${presentation.description}`,
      retryable: presentation.retryable,
      stage: null,
    }, error.code, { reason: error.reason });
  }
  if (error instanceof WorkshopPreviewActionSupersededError) {
    return Object.freeze({ ui: null, report: null });
  }
  if (error instanceof WorkshopPreviewWorkerActionError) {
    return dispositionForWorkerFailure(error);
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
        ?? (isSolverBootstrapStage(error.stage) ? 'resolver' : 'internal'),
      retryable: error.retryable,
      stage: error.workerFailure?.stage ?? error.stage,
      ...(error.failureId ? { failureId: error.failureId } : {}),
    });
    if (error.reportedByServer) {
      return uiOnlyDisposition(presentation, registryFailure ? 'registry' : 'action');
    }
    return reportableDisposition(
      error,
      presentation,
      registryFailure
        ? error.workerFailure?.code ?? error.code
        : error.code,
      {
        target: registryFailure ? 'registry' : 'action',
        reason: error.registryFailureReason,
      },
    );
  }
  if (error instanceof WorkshopPreviewWorkerRuntimeError) {
    const presentation = withFailure(
      unavailableSolverStages.has(error.stage)
        ? WORKSHOP_PREVIEW_UI_ERRORS.checkEngineUnavailable
        : WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed,
      { stage: error.stage },
    );
    return reportableDisposition(error, presentation, error.code);
  }
  if (error instanceof WorkshopTavernApplyPlanError) {
    if (error.workerCode !== 'plan-invalid') {
      return uiOnlyDisposition(WORKSHOP_PREVIEW_UI_ERRORS.checkIncomplete);
    }
    const reason = error.workerReason ?? 'plan-contract-invalid';
    const internal = reason === 'plan-contract-invalid';
    return reportableDisposition(
      error,
      internal
        ? withFailure(WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed, {
          category: 'internal',
        })
        : WORKSHOP_PREVIEW_UI_ERRORS.tavernPlanInvalid,
      `WORKSHOP_TAVERN_APPLY_PLAN_${reason.toUpperCase().replaceAll('-', '_')}`,
      { target: 'action' },
    );
  }
  if (error instanceof WorkshopPrivateArtifactReadError) {
    const retryAdvice = error.retryAfterMilliseconds !== null && error.retryAfterMilliseconds > 0
      ? `Wait ${Math.ceil(error.retryAfterMilliseconds / 1_000).toLocaleString('en-US')} seconds and retry.`
      : "Retry later.";
    const recoverable = {
      'authorization-required': WORKSHOP_PREVIEW_UI_ERRORS.artifactAuthorizationRequired,
      'permission-denied': {
        code: 'artifact-permission-denied', category: 'action', retryable: false, stage: null,
        message: "This account lacks download permission. Nothing was applied; check its access permissions or select installable content.",
      },
      'release-unavailable': {
        code: 'artifact-release-unavailable', category: 'registry', retryable: false, stage: null,
        message: "The selected version is no longer downloadable. Nothing was applied; reload the directory and select an installable version.",
      },
      'rate-limited': {
        code: 'artifact-rate-limited', category: 'action', retryable: true, stage: null,
        message: `Download requests are too frequent. Nothing was applied; ${retryAdvice}`,
      },
      'download-expired': {
        code: 'artifact-download-expired', category: 'action', retryable: true, stage: null,
        message: "Download authorization expired or was denied. Nothing was applied; download again. If it still fails, retry later or include diagnostics in feedback.",
      },
      'temporarily-unavailable': {
        ...WORKSHOP_PREVIEW_UI_ERRORS.artifactUnavailable,
        message: `Installation content is temporarily unavailable. Nothing was applied; ${retryAdvice}`,
      },
      'verification-failed': WORKSHOP_PREVIEW_UI_ERRORS.artifactInvalid,
    } satisfies Record<typeof error.reason, WorkshopPreviewUiError>;
    const artifactPresentation = recoverable[error.reason];
    const verificationMessages = {
      http: "The download service did not return the selected content. Nothing was applied; reload the directory and retry.",
      'response-format': "The download service returned an invalid content format. Nothing was applied; retry later and include diagnostics in feedback if it still fails.",
      'response-decode': "Download information is unreadable. Nothing was applied; retry later and include diagnostics in feedback if it still fails.",
      'byte-length': "The installation file is incomplete or its size does not match the directory record. Nothing was applied; download again, then reload the directory if needed.",
      digest: "Installation content does not match the selected version's verification record. Nothing was applied; download again and include diagnostics in feedback if it still fails.",
      'release-mismatch': "Download information does not match the selected version. Nothing was applied; reload the directory and select an installable version.",
    };
    const diagnosticCode = `WORKSHOP_PRIVATE_ARTIFACT_${error.stage.toUpperCase()}_${(error.detail ?? error.reason).toUpperCase().replaceAll('-', '_')}` as const;
    const presentation = withFailure({
      ...artifactPresentation,
      ...(error.detail && error.detail !== 'http' ? { code: diagnosticCode } : {}),
      ...(error.reason === 'verification-failed' && error.detail
        ? { message: verificationMessages[error.detail] } : {}),
    }, {
      stage: error.stage,
      failureId: error.failureId,
      status: error.status,
      retryAfterMilliseconds: error.retryAfterMilliseconds,
    });
    if (error.reportedByServer || (error.reason !== 'temporarily-unavailable' && error.reason !== 'verification-failed')) {
      return uiOnlyDisposition(presentation);
    }
    return reportableDisposition(
      error,
      presentation,
      diagnosticCode,
      { target: 'action' },
    );
  }
  if (error instanceof WorkshopPreviewWorkerProtocolError) {
    const presentation = withFailure(
      WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed,
      { category: 'internal', stage: 'worker-communication' },
    );
    return reportableDisposition(error, presentation, error.code);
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
    new Error('Unexpected Workshop preview failure'),
    presentation,
    'WORKSHOP_PREVIEW_UNEXPECTED',
  );
}

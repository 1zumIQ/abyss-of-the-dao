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
  type WorkshopPreviewBootstrapStage,
  type WorkshopPreviewWorkerRuntimeStage,
} from '@/modules/local-preview/client/workshop-preview-errors';
import {
  localPreviewAnalysisPresentationV1,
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
  | WorkshopPreviewBootstrapStage
  | WorkshopPreviewWorkerRuntimeStage
  | Extract<
    WorkshopPreviewWorkerFailure,
    { category: 'resolver' }
  >['stage'];

export type WorkshopPreviewUiError = Readonly<{
  code: WorkshopPreviewUiErrorCode;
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
    message: '仅含预设，无可安装内容；请在开局界面选用。',
    retryable: false,
    stage: null,
  }),
  cardInvalid: Object.freeze({
    code: 'card-invalid',
    category: 'input',
    message: '无法读取该角色卡，请检查文件后重试。',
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
    message: '内容已更新，请刷新页面后重试。',
    retryable: false,
    stage: null,
  }),
  sessionEnded: Object.freeze({
    code: 'session-ended',
    category: 'lifecycle',
    message: '预览已结束，请刷新页面后重试。',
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
    message: '自动检查引擎未能加载，请重试；如果仍然失败，请刷新页面。',
    retryable: true,
    stage: null,
  }),
  checkEngineFailed: Object.freeze({
    code: 'check-engine-failed',
    category: 'resolver',
    message: '自动检查引擎运行异常，本次调整尚未应用；请重试。',
    retryable: true,
    stage: null,
  }),
  artifactAuthorizationRequired: Object.freeze({
    code: 'artifact-authorization-required',
    category: 'action',
    message: '登录状态已失效，本次尚未应用；请重新登录后重试。',
    retryable: true,
    stage: null,
  }),
  artifactUnavailable: Object.freeze({
    code: 'artifact-unavailable',
    category: 'registry',
    message: '安装内容暂时无法读取，本次尚未应用；请稍后重试。',
    retryable: true,
    stage: null,
  }),
  artifactInvalid: Object.freeze({
    code: 'artifact-invalid',
    category: 'registry',
    message: '安装内容校验未通过，本次尚未应用；请重新读取后重试。',
    retryable: true,
    stage: null,
  }),
  tavernPlanInvalid: Object.freeze({
    code: 'tavern-plan-invalid',
    category: 'action',
    message: '当前角色卡条目无法形成精确的 Tavern 修改计划；请重新读取角色后检查重复或已变化的条目。',
    retryable: true,
    stage: null,
  }),
  tavernBaselineRefreshRequired: Object.freeze({
    code: 'tavern-baseline-refresh-required',
    category: 'action',
    message: '已应用到 Tavern，但写入后的状态未能载入；请重新读取当前角色。',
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
  if (failure.category === 'input') {
    return WORKSHOP_PREVIEW_UI_ERRORS.cardInvalid;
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
      error: presentation,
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
  const presentation = presentationForWorkerFailure(error.failure);
  return error.failure.category === 'resolver'
      || error.failure.category === 'internal'
    ? reportableDisposition(error, presentation, error.failure.code)
    : uiOnlyDisposition(
        presentation,
        error.failure.category === 'registry' ? 'registry' : 'action',
      );
}

export function classifyWorkshopPreviewFailure(
  error: unknown,
): WorkshopPreviewFailureDisposition {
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
    });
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
    if (error.reason === 'authorization-required') {
      return uiOnlyDisposition(
        WORKSHOP_PREVIEW_UI_ERRORS.artifactAuthorizationRequired,
      );
    }
    if (error.reason === 'temporarily-unavailable') {
      return reportableDisposition(
        error,
        WORKSHOP_PREVIEW_UI_ERRORS.artifactUnavailable,
        `WORKSHOP_PRIVATE_ARTIFACT_${error.stage.toUpperCase()}_UNAVAILABLE`,
        { target: 'action' },
      );
    }
    return reportableDisposition(
      error,
      WORKSHOP_PREVIEW_UI_ERRORS.artifactInvalid,
      'WORKSHOP_PRIVATE_ARTIFACT_VERIFICATION_FAILED',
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

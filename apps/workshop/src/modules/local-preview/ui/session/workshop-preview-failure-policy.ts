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
  | 'card-invalid'
  | 'registry-unavailable'
  | 'snapshot-expired'
  | 'session-ended'
  | 'apply-outcome-unknown'
  | 'check-incomplete'
  | 'check-engine-unavailable'
  | 'check-engine-failed'
  | 'artifact-unavailable'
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
  applyOutcomeUnknown: Object.freeze({
    code: 'apply-outcome-unknown',
    category: 'action',
    message: '应用结果未知，可能已部分写入；本次会话已失效，请重新加载 Tavern 后核对。',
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
  artifactUnavailable: Object.freeze({
    code: 'artifact-unavailable',
    category: 'registry',
    message: '安装内容读取或校验失败，本次尚未应用；请重试。',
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

function isApplyOutcomeUnknown(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  try {
    return Reflect.get(error, 'controllerCode') === 'apply-outcome-unknown';
  } catch {
    return false;
  }
}

export function classifyWorkshopPreviewFailure(
  error: unknown,
): WorkshopPreviewFailureDisposition {
  if (error instanceof WorkshopPreviewActionSupersededError) {
    return Object.freeze({ ui: null, report: null });
  }
  if (isApplyOutcomeUnknown(error)) {
    const presentation = WORKSHOP_PREVIEW_UI_ERRORS.applyOutcomeUnknown;
    return reportableDisposition(
      new Error('Workshop Tavern apply outcome is unknown'),
      presentation,
      'APPLY_OUTCOME_UNKNOWN',
    );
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
    return uiOnlyDisposition(WORKSHOP_PREVIEW_UI_ERRORS.artifactUnavailable);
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

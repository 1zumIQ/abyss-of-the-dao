import type {
  WorkshopPreviewWorkerFailureV1,
} from '@/modules/local-preview/worker/protocol';
import {
  WorkshopPreviewActionSupersededError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewSessionTerminatedError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewWorkerProtocolError,
  WorkshopPreviewWorkerRuntimeError,
  type WorkshopPreviewBootstrapStage,
  type WorkshopPreviewWorkerRuntimeStage,
} from '@/modules/local-preview/client/workshop-preview-errors';
import {
  localPreviewAnalysisPresentationV1,
} from '@/modules/local-preview/ui/view-model';

export type WorkshopPreviewFailureCategory =
  WorkshopPreviewWorkerFailureV1['category'];

export type WorkshopPreviewUiErrorCode =
  | 'card-invalid'
  | 'registry-unavailable'
  | 'snapshot-expired'
  | 'session-ended'
  | 'apply-outcome-unknown'
  | 'check-incomplete'
  | 'check-engine-unavailable'
  | 'check-engine-failed';

export type WorkshopPreviewFailureStage =
  | WorkshopPreviewBootstrapStage
  | WorkshopPreviewWorkerRuntimeStage
  | Extract<
    WorkshopPreviewWorkerFailureV1,
    { category: 'resolver' }
  >['stage'];

export type WorkshopPreviewUiError = Readonly<{
  code: WorkshopPreviewUiErrorCode;
  category: WorkshopPreviewFailureCategory;
  message: string;
  retryable: boolean;
  stage: WorkshopPreviewFailureStage | null;
}>;

export type WorkshopPreviewFailureDisposition = Readonly<{
  error: WorkshopPreviewUiError | null;
  report: Readonly<{
    error: Error;
    projection: Readonly<{
      kind: 'WorkshopPreviewFailure';
      code: string;
      classification: WorkshopPreviewFailureCategory;
      phase?: WorkshopPreviewFailureStage;
      retryable: boolean;
    }>;
  }> | null;
}>;

const CHECK_INCOMPLETE_PRESENTATION =
  localPreviewAnalysisPresentationV1['check-incomplete'];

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
    message: '暂时无法加载公开目录，仍可查看角色卡中的已安装内容。',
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
    retryable?: boolean;
    stage?: WorkshopPreviewFailureStage | null;
  }>,
): WorkshopPreviewUiError {
  return Object.freeze({ ...presentation, ...input });
}

function presentationForWorkerFailure(
  failure: WorkshopPreviewWorkerFailureV1,
): WorkshopPreviewUiError {
  if (failure.category === 'input') {
    return WORKSHOP_PREVIEW_UI_ERRORS.cardInvalid;
  }
  if (failure.category === 'registry') {
    return WORKSHOP_PREVIEW_UI_ERRORS.registryUnavailable;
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
): WorkshopPreviewFailureDisposition {
  const projection = Object.freeze({
    kind: 'WorkshopPreviewFailure',
    code,
    classification: presentation.category,
    ...(presentation.stage === null ? {} : { phase: presentation.stage }),
    retryable: presentation.retryable,
  });
  return Object.freeze({
    error: presentation,
    report: Object.freeze({ error, projection }),
  });
}

function dispositionForWorkerFailure(
  error: WorkshopPreviewWorkerActionError,
): WorkshopPreviewFailureDisposition {
  const presentation = presentationForWorkerFailure(error.failure);
  return error.failure.category === 'resolver'
      || error.failure.category === 'internal'
    ? reportableDisposition(error, presentation, error.failure.code)
    : Object.freeze({ error: presentation, report: null });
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
    return Object.freeze({ error: null, report: null });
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
    const workerPresentation = error.workerFailure === null
      ? null
      : presentationForWorkerFailure(error.workerFailure);
    const base = workerPresentation
      ?? presentationForBootstrapStage(error.stage);
    const presentation = withFailure(base, {
      category: workerPresentation?.category
        ?? (isSolverBootstrapStage(error.stage) ? 'resolver' : 'internal'),
      retryable: error.retryable,
      stage: error.workerFailure?.stage ?? error.stage,
    });
    return reportableDisposition(error, presentation, error.code);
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
  if (error instanceof WorkshopPreviewWorkerProtocolError) {
    const presentation = withFailure(
      WORKSHOP_PREVIEW_UI_ERRORS.checkEngineFailed,
      { category: 'internal', stage: 'worker-communication' },
    );
    return reportableDisposition(error, presentation, error.code);
  }
  if (error instanceof WorkshopPreviewSessionTerminatedError) {
    return Object.freeze({
      error: WORKSHOP_PREVIEW_UI_ERRORS.sessionEnded,
      report: null,
    });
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

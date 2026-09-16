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
    message: '这个作品只包含开局预设，无需安装，请在开局创建器中选用。',
    retryable: false,
    stage: null,
  }),
  cardInvalid: Object.freeze({
    code: 'card-invalid',
    category: 'input',
    message: '未能导入该角色卡，请确认文件完整，或从酒馆重新导出 JSON 文件后选择。',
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
    message: '当前预览已过期，请刷新页面后重试。',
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
    message: '无法确认要修改的角色卡条目。请重新读取当前角色，并检查是否有重复或已变化的条目。',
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
  LOCAL_SNAPSHOT_FILE_INVALID: '无法识别所选文件，请重新选择从酒馆导出的角色卡 JSON 文件。',
  LOCAL_SNAPSHOT_FILE_READ_FAILED: '文件读取未完成，请确认文件仍可访问，然后重新选择文件。',
  LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED: '角色卡文件过大，请减少内容后重新导出。',
  LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED: '读取到的角色卡内容过大，请减少内容后重新导出。',
  LOCAL_SNAPSHOT_INVALID_UTF8: '文件编码无法读取，请使用 UTF-8 编码保存，或从酒馆重新导出 JSON 文件。',
  LOCAL_SNAPSHOT_INVALID_JSON: '文件不是完整有效的 JSON，或包含重复字段。请从酒馆重新导出角色卡后选择。',
  LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED: '角色卡内容嵌套过深，请简化嵌套内容后重新导出。',
  LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED: '角色卡内容过多，请精简不需要的内容后重新导出。',
  LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED: '角色卡中的单段文本过长，请缩短文本后重新导出。',
  LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED: '角色卡中的世界书和正则条目过多，请删减不需要的条目后重新导出。',
  LOCAL_SNAPSHOT_CARD_INVALID: '文件内容不符合角色卡格式，请选择从酒馆导出的角色卡 JSON 文件。',
};

function inputFailurePresentation(
  failure: Extract<WorkshopPreviewWorkerFailure, { category: 'input' }>,
): WorkshopPreviewUiError {
  if (!failure.reason) return WORKSHOP_PREVIEW_UI_ERRORS.cardInvalid;
  const violation = failure.resourceViolation;
  const names: Record<LocalSnapshotResourceViolation['resource'], string> = {
    'utf8-bytes': '文件字节数',
    'json-depth': '嵌套层数',
    'local-entries': '世界书与正则条目总数',
    'json-nodes': '内容项数',
    'string-utf8-bytes': '单段文本字节数',
  };
  const bound = violation
    ? `上限：${names[violation.resource]} ${violation.limit.toLocaleString('en-US')}；本次检测到 ${violation.actual.toLocaleString('en-US')}。`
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
  releases: '已安装扩展数',
  entries: '内容条目数',
  releaseDocumentBytes: '安装内容大小',
  graphNodes: '扩展与组件数',
  graphRelationFactsPerSide: '依赖与冲突关系数',
  packageSelections: '安装清单条目数',
  diffEntryItems: '变更的条目数',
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
    message: `内容过多：${label}已达 ${formatProfileBudgetValue(violation.budget, violation.actual)}`
      + `（上限 ${formatProfileBudgetValue(violation.budget, violation.limit)}）。`
      + '请减少已安装的扩展或内容后重新检查。',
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
      ? `请等待 ${Math.ceil(error.retryAfterMilliseconds / 1_000).toLocaleString('en-US')} 秒后重试。`
      : '请稍后重试。';
    const recoverable = {
      'authorization-required': WORKSHOP_PREVIEW_UI_ERRORS.artifactAuthorizationRequired,
      'permission-denied': {
        code: 'artifact-permission-denied', category: 'action', retryable: false, stage: null,
        message: '当前账号没有下载权限，本次尚未应用；请确认所用账号的访问权限，或选择可安装的内容。',
      },
      'release-unavailable': {
        code: 'artifact-release-unavailable', category: 'registry', retryable: false, stage: null,
        message: '所选版本已无法下载，本次尚未应用；请重新加载目录，选择仍可安装的版本。',
      },
      'rate-limited': {
        code: 'artifact-rate-limited', category: 'action', retryable: true, stage: null,
        message: `下载请求过于频繁，本次尚未应用；${retryAdvice}`,
      },
      'download-expired': {
        code: 'artifact-download-expired', category: 'action', retryable: true, stage: null,
        message: '本次下载授权已失效或被拒绝，本次尚未应用；请重新下载。若仍失败，请稍后重试或携带诊断反馈。',
      },
      'temporarily-unavailable': {
        ...WORKSHOP_PREVIEW_UI_ERRORS.artifactUnavailable,
        message: `安装内容暂时无法读取，本次尚未应用；${retryAdvice}`,
      },
      'verification-failed': WORKSHOP_PREVIEW_UI_ERRORS.artifactInvalid,
    } satisfies Record<typeof error.reason, WorkshopPreviewUiError>;
    const artifactPresentation = recoverable[error.reason];
    const verificationMessages = {
      http: '下载服务未能返回所选内容，本次尚未应用；请重新加载目录后重试。',
      'response-format': '下载服务返回的内容格式不正确，本次尚未应用；请稍后重试，若仍失败请携带诊断反馈。',
      'response-decode': '下载信息无法读取，本次尚未应用；请稍后重试，若仍失败请携带诊断反馈。',
      'byte-length': '安装文件不完整或大小与目录记录不一致，本次尚未应用；请重新下载，若仍失败请重新加载目录。',
      digest: '安装内容与所选版本的校验记录不一致，本次尚未应用；请重新下载，若仍失败请携带诊断反馈。',
      'release-mismatch': '下载信息与所选版本不一致，本次尚未应用；请重新加载目录，再选择可安装的版本。',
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

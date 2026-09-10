'use client';

import { WorkshopDataError } from '@/modules/client-data';

export type DraftMutationObservationErrorCode =
  | 'CURRENT_SECTION_CHANGED'
  | 'DRAFT_REVISION_CHANGED'
  | 'DRAFT_SAVE_PENDING';

export class DraftMutationObservationError extends Error {
  constructor(readonly code: DraftMutationObservationErrorCode) {
    super(code === 'CURRENT_SECTION_CHANGED'
      ? '当前编辑分区已经变化，请重新读取后再试。'
      : code === 'DRAFT_REVISION_CHANGED'
        ? '草稿版本已经变化，请重新读取后再试。'
        : '上次更新尚未保存，请重新读取当前分区后再保存。');
    this.name = 'DraftMutationObservationError';
  }
}

export class DraftStructuralReloadError extends Error {
  readonly code = 'DRAFT_RELOAD_REQUIRED' as const;
  readonly committed = true as const;

  constructor() {
    super('操作已经完成，但无法刷新本地内容；请重新载入最新草稿。');
    this.name = 'DraftStructuralReloadError';
  }
}

export class DraftRevisionConflictError extends Error {
  constructor(message = '草稿已在其它页面更新', readonly failureId: string | null = null) {
    super(message);
    this.name = 'DraftRevisionConflictError';
  }
}

export class DraftMutationRequestError extends Error {
  constructor(
    message: string,
    readonly uncertain = false,
    readonly failureId: string | null = null,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'DraftMutationRequestError';
  }
}

export class WorkshopAuthoringApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly failureId: string | null = null,
    readonly retryAfterMilliseconds: number | null = null,
  ) {
    super(message);
    this.name = 'WorkshopAuthoringApiError';
  }
}

export class WorkshopAuthoringValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkshopAuthoringValidationError';
  }
}

/** Converts authoring transport failures into safe, actionable UI copy. */
export function presentWorkshopAuthoringFailure(
  error: unknown,
  fallback = '草稿操作未完成。',
): string {
  if (error instanceof DraftMutationObservationError) return error.message;
  if (error instanceof DraftStructuralReloadError) return error.message;
  if (error instanceof DraftRevisionConflictError) {
    return '草稿已在其它页面更新，请重新读取最新版本。';
  }
  if (error instanceof DraftMutationRequestError && error.uncertain) {
    return '操作结果尚未确认，请重新读取最新状态后再继续。';
  }
  if (error instanceof WorkshopAuthoringValidationError) return error.message;
  if (error instanceof WorkshopDataError) {
    if (error.kind === 'network') {
      return '网络连接中断，未能读取最新草稿，请稍后重新读取。';
    }
    if (error.kind === 'decode') {
      return '读取草稿时收到无法识别的数据，请稍后重新读取；若仍失败，请复制诊断信息反馈问题。';
    }
  }
  if (!(error instanceof WorkshopAuthoringApiError || error instanceof WorkshopDataError)) return fallback;
  switch (error.code) {
    case 'SOURCE_BINDING_INVALID':
      return '无法确认草稿内容及引用资源是否完整，本次操作未完成。请保留当前输入，稍后重试；若仍失败，请复制诊断信息反馈问题。';
    case 'PACKAGE_SLUG_CONFLICT':
      return '这个作品 ID 已被占用，请换一个后重试。';
    case 'CREATE_REQUEST_CONFLICT':
      return '创建请求与当前输入不一致；请修改输入后重试。';
    case 'VALIDATION_RATE_LIMITED': {
      const delay = error.retryAfterMilliseconds;
      return delay !== null && Number.isSafeInteger(delay) && delay > 0
        ? `校验请求过于频繁，请在 ${Math.ceil(delay / 1_000)} 秒后再试。`
        : '校验请求过于频繁，请稍后再试。';
    }
    case 'VALIDATION_CAPACITY_EXCEEDED':
      return '账号已有校验任务正在排队或运行，请等待任务完成后再试。';
    case 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED':
      return '账号当前可编辑草稿的校验额度不足，本次操作未完成。请缩减内容，或先提交已通过校验的草稿、删除不再需要的未发布作品；仍无法校验时，请复制诊断信息反馈。';
    case 'MUTABLE_DRAFT_QUOTA_EXCEEDED':
      return '账号的未发布内容额度不足；请缩减内容，或先发布或删除其他未发布作品。';
    case 'PRIVATE_BLOB_QUOTA_EXCEEDED':
      return '账号的图片空间已用尽；请移除未使用图片，或等待上传预留释放后再试。';
    case 'SOURCE_SIZE_EXCEEDED':
      return '原始图片文件超过上传大小限制，请压缩后再试。';
    case 'NORMALIZED_SIZE_EXCEEDED':
      return '图片规范化后的文件仍超过大小限制，请降低尺寸或复杂度后再试。';
    case 'NORMALIZATION_FAILED':
      return '服务端未能完成图片规范化；上传预留会自动回收，请稍后重试。';
    case 'NORMALIZATION_PROVIDER_UNAVAILABLE':
      return '图片处理服务暂时不可用；本次上传预留会自动回收，请稍后重新上传。';
  }
  switch (error.status) {
    case 401:
      return '登录状态已失效，请重新登录后再试。';
    case 403:
      return '当前账号没有执行这项操作的权限。';
    case 409:
      return '服务器状态已经变化，请重新读取后再试。';
    case 413:
      return '提交的内容过大，请调整后再试。';
    case 415:
    case 422:
      return '提交的内容不符合当前要求，请检查后再试。';
    case 429:
      return '请求过于频繁，请稍后再试。';
    case 503:
      return '服务暂时不可用，请稍后再试。';
    default:
      return fallback;
  }
}

export type WorkshopAuthoringFailureDetails = Readonly<{
  code: string | null;
  failureId: string | null;
}>;

export function getWorkshopAuthoringFailureDetails(error: unknown): WorkshopAuthoringFailureDetails {
  if (error instanceof WorkshopAuthoringApiError || error instanceof DraftMutationRequestError || error instanceof WorkshopDataError) {
    return { code: error.code, failureId: error.failureId };
  }
  if (error instanceof DraftRevisionConflictError) {
    return { code: 'DRAFT_REVISION_CONFLICT', failureId: error.failureId };
  }
  return { code: null, failureId: null };
}

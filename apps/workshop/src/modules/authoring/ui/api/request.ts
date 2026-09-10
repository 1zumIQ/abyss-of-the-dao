'use client';

import { z } from 'zod';

import {
  parseRetryAfterMilliseconds,
  WorkshopDataError,
} from '@/modules/client-data';

import {
  presentDraftMutationFailure,
  DraftMutationRequestError,
  DraftRevisionConflictError,
} from '../state/draft-mutation-coordinator';

const envelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.unknown(),
});

const errorEnvelopeSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    code: z.string(),
    message: z.string().min(1),
  }),
});

export class WorkshopAuthoringApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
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
  fallback: string,
): string {
  if (
    error instanceof DraftMutationRequestError
    || error instanceof DraftRevisionConflictError
  ) {
    return presentDraftMutationFailure(error, fallback);
  }
  if (error instanceof WorkshopAuthoringValidationError) return error.message;
  if (!(error instanceof WorkshopAuthoringApiError)) return fallback;
  switch (error.code) {
    case 'PACKAGE_SLUG_CONFLICT':
      return '这个作品 ID 已被占用，请换一个后重试。';
    case 'CREATE_REQUEST_CONFLICT':
      return '创建请求与当前输入不一致；请修改输入后重试。';
    case 'VALIDATION_RATE_LIMITED':
      return '校验请求过于频繁，请稍后再试。';
    case 'VALIDATION_CAPACITY_EXCEEDED':
      return '账号已有校验任务正在排队或运行，请等待任务完成后再试。';
    case 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED':
      return '账号可编辑草稿的校验快照额度不足；请缩减内容、提交已通过校验的草稿，或删除不再需要的未发布工作项。';
    case 'MUTABLE_DRAFT_QUOTA_EXCEEDED':
      return '账号的未发布内容额度已用尽；请缩减内容，或先发布、删除其它未发布工作项。';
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

export function encoded(value: string): string {
  return encodeURIComponent(value);
}

export function draftPath(draftId: string, suffix = ''): string {
  return `/workshop/api/drafts/${encoded(draftId)}${suffix}`;
}

export function jsonRequest(method: string, body: unknown): RequestInit {
  return {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  };
}

async function readJson(response: Response, uncertain: boolean): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new DraftMutationRequestError('服务器返回了无法识别的响应', uncertain);
  }
}

type DecodeResult<Value> =
  | Readonly<{ success: true; data: Value }>
  | Readonly<{ success: false }>;

function isCommittedMutationFailure(code: string): boolean {
  return code === 'NORMALIZATION_PROVIDER_UNAVAILABLE';
}

async function requestDecodedData<Value>(
  pathname: string,
  decode: (body: unknown) => DecodeResult<Value>,
  init?: RequestInit,
): Promise<Value> {
  const mutating = Boolean(init?.method && init.method !== 'GET');
  let response: Response;
  try {
    response = await fetch(pathname, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
    });
  } catch {
    if (!mutating) {
      throw new WorkshopDataError('network', '网络连接中断，请稍后重试');
    }
    throw new DraftMutationRequestError('网络连接中断，正在确认保存结果', true);
  }
  let body: unknown;
  try {
    body = await readJson(response, mutating);
  } catch (error) {
    if (!mutating && error instanceof DraftMutationRequestError) {
      if (!response.ok) {
        throw new WorkshopDataError(
          'http',
          'Workshop 服务暂时不可用',
          response.status,
          'SERVICE_UNAVAILABLE',
          parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
        );
      }
      throw new WorkshopDataError(
        'decode',
        '服务器返回了无法识别的 Workshop 数据',
        response.status,
      );
    }
    throw error;
  }
  if (!response.ok) {
    const error = errorEnvelopeSchema.safeParse(body);
    const code = error.success ? error.data.data.code : 'SERVICE_UNAVAILABLE';
    const message = error.success ? error.data.data.message : 'Workshop 服务暂时不可用';
    if (!mutating) {
      throw new WorkshopDataError(
        'http',
        message,
        response.status,
        code,
        parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
      );
    }
    if (
      response.status === 409
      && (code === 'DRAFT_REVISION_CONFLICT' || code === 'VALIDATION_RUN_STALE')
    ) {
      throw new DraftRevisionConflictError(message);
    }
    if (
      response.status >= 500
      && !isCommittedMutationFailure(code)
    ) {
      throw new DraftMutationRequestError(message, true);
    }
    throw new WorkshopAuthoringApiError(response.status, code, message);
  }
  const parsed = decode(body);
  if (!parsed.success) {
    if (!mutating) {
      throw new WorkshopDataError(
        'decode',
        '服务器返回了不兼容的 Workshop 数据',
        response.status,
      );
    }
    throw new DraftMutationRequestError('服务器返回了不兼容的 Workshop 数据', true);
  }
  return parsed.data;
}

export function requestData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  init?: RequestInit,
): Promise<Value> {
  return requestDecodedData(pathname, (body) => {
    const envelope = envelopeSchema.safeParse(body);
    return envelope.success
      ? schema.safeParse(envelope.data.data)
      : { success: false };
  }, init);
}

export function requestVersionedData<Value>(
  pathname: string,
  envelopeReader: z.ZodType<Value>,
  init?: RequestInit,
): Promise<Value> {
  return requestDecodedData(
    pathname,
    (body) => envelopeReader.safeParse(body),
    init,
  );
}

export async function requestEnvelope<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  init?: RequestInit,
  acceptedOutcomeStatuses: readonly number[] = [],
): Promise<Value> {
  const mutating = Boolean(init?.method && init.method !== 'GET');
  let response: Response;
  try {
    response = await fetch(pathname, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
    });
  } catch {
    if (!mutating) {
      throw new WorkshopDataError('network', '网络连接中断，请稍后重试');
    }
    throw new DraftMutationRequestError('网络连接中断，正在确认保存结果', true);
  }
  let body: unknown;
  try {
    body = await readJson(response, mutating);
  } catch (error) {
    if (!mutating && error instanceof DraftMutationRequestError) {
      if (
        !response.ok
        && !acceptedOutcomeStatuses.includes(response.status)
      ) {
        throw new WorkshopDataError(
          'http',
          'Workshop 服务暂时不可用',
          response.status,
          'SERVICE_UNAVAILABLE',
          parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
        );
      }
      throw new WorkshopDataError(
        'decode',
        '服务器返回了无法识别的 Workshop 数据',
        response.status,
      );
    }
    throw error;
  }
  if (!response.ok && !acceptedOutcomeStatuses.includes(response.status)) {
    const error = errorEnvelopeSchema.safeParse(body);
    const code = error.success ? error.data.data.code : 'SERVICE_UNAVAILABLE';
    const message = error.success ? error.data.data.message : 'Workshop 服务暂时不可用';
    if (!mutating) {
      throw new WorkshopDataError(
        'http',
        message,
        response.status,
        code,
        parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
      );
    }
    if (response.status === 409 && code === 'DRAFT_REVISION_CONFLICT') {
      throw new DraftRevisionConflictError(message);
    }
    if (
      response.status >= 500
      && !isCommittedMutationFailure(code)
    ) {
      throw new DraftMutationRequestError(message, true);
    }
    throw new WorkshopAuthoringApiError(response.status, code, message);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    if (!mutating) {
      throw new WorkshopDataError(
        'decode',
        '服务器返回了不兼容的 Workshop 数据',
        response.status,
      );
    }
    throw new DraftMutationRequestError('服务器返回了不兼容的 Workshop 数据', true);
  }
  return parsed.data;
}

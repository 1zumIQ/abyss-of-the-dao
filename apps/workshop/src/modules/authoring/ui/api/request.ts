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

export async function requestData<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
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
    if (response.status >= 500) {
      throw new DraftMutationRequestError(message, true);
    }
    throw new WorkshopAuthoringApiError(response.status, code, message);
  }
  const envelope = envelopeSchema.safeParse(body);
  if (!envelope.success) {
    if (!mutating) {
      throw new WorkshopDataError(
        'decode',
        '服务器返回了不兼容的 Workshop 数据',
        response.status,
      );
    }
    throw new DraftMutationRequestError('服务器返回了不兼容的 Workshop 数据', true);
  }
  const parsed = schema.safeParse(envelope.data.data);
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
    if (response.status >= 500) {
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

'use client';

import { z } from 'zod';
import { readWorkshopFailureId } from '@/platform/observability/support';

import {
  parseRetryAfterMilliseconds,
  WorkshopDataError,
} from '@/modules/client-data';

import {
  WorkshopAuthoringApiError,
  DraftMutationRequestError,
  DraftRevisionConflictError,
} from '../failures';
export {
  WorkshopAuthoringApiError,
  WorkshopAuthoringValidationError,
  presentWorkshopAuthoringFailure,
} from '../failures';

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
    throw new DraftMutationRequestError(
      '服务器返回了无法识别的响应', uncertain, readWorkshopFailureId(response.headers),
    );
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
  const failureId = readWorkshopFailureId(response.headers);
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
          failureId,
        );
      }
      throw new WorkshopDataError(
        'decode',
        '服务器返回了无法识别的 Workshop 数据',
        response.status, undefined, undefined, failureId,
      );
    }
    throw error;
  }
  // A non-2xx status may carry a real submission outcome. Only a validated
  // outcome bypasses the standard error envelope; status alone is not evidence.
  const parsed = response.ok || acceptedOutcomeStatuses.includes(response.status)
    ? decode(body)
    : { success: false } as const;
  if (parsed.success) return parsed.data;
  if (!response.ok) {
    const error = errorEnvelopeSchema.safeParse(body);
    if (!error.success && mutating && acceptedOutcomeStatuses.includes(response.status)) {
      throw new DraftMutationRequestError('服务器返回了不兼容的提交结果', true, failureId);
    }
    const code = error.success ? error.data.data.code : 'SERVICE_UNAVAILABLE';
    const message = error.success ? error.data.data.message : 'Workshop 服务暂时不可用';
    if (!mutating) {
      throw new WorkshopDataError(
        'http',
        message,
        response.status,
        code,
        parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
        failureId,
      );
    }
    if (
      response.status === 409
      && (code === 'DRAFT_REVISION_CONFLICT' || code === 'VALIDATION_RUN_STALE')
    ) {
      throw new DraftRevisionConflictError(message, failureId);
    }
    if (
      response.status >= 500
      && !isCommittedMutationFailure(code)
    ) {
      throw new DraftMutationRequestError(message, true, failureId, code);
    }
    throw new WorkshopAuthoringApiError(
      response.status, code, message, failureId,
      parseRetryAfterMilliseconds(response.headers.get('Retry-After')),
    );
  }
  if (!mutating) {
    throw new WorkshopDataError(
      'decode',
      '服务器返回了不兼容的 Workshop 数据',
      response.status, undefined, undefined, failureId,
    );
  }
  throw new DraftMutationRequestError('服务器返回了不兼容的 Workshop 数据', true, failureId);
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

export function requestEnvelope<Value>(
  pathname: string,
  schema: z.ZodType<Value>,
  init?: RequestInit,
  acceptedOutcomeStatuses: readonly number[] = [],
): Promise<Value> {
  return requestDecodedData(pathname, (body) => schema.safeParse(body), init, acceptedOutcomeStatuses);
}

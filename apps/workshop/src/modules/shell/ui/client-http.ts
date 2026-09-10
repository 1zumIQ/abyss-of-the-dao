'use client';

import { z } from 'zod';
import { readWorkshopFailureId } from '@/platform/observability/support';

export const WORKSHOP_MUTATION_HTTP_SCHEMA_VERSION = 1 as const;

export const workshopMutationErrorSchema = z.object({
  schemaVersion: z.literal(WORKSHOP_MUTATION_HTTP_SCHEMA_VERSION),
  data: z.object({
    code: z.string().min(1).max(96).optional(),
    message: z.string().min(1).max(256),
    outcomeUnknown: z.boolean().optional(),
  }),
});

const mutationOutcomeUnknownMessage =
  '操作已经发送，但结果尚未确认；请重新读取状态，并使用相同内容重试';

export class WorkshopMutationError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly outcomeUnknown = false,
    readonly failureId: string | null = null,
  ) {
    super(message);
    this.name = 'WorkshopMutationError';
  }
}

/** Maps shared transport semantics to safe UI copy. */
export function presentWorkshopMutationFailure(
  error: unknown,
  fallback: string,
): string {
  if (!(error instanceof WorkshopMutationError)) return fallback;
  // These messages are authored locally by sendWorkshopMutation; they never
  // originate from a response body and preserve the command's uncertainty.
  if (error.outcomeUnknown) return error.message;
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

/** Keeps a committed command distinct from a later projection refresh. */
export async function refreshWorkshopProjection(
  refresh?: () => void | Promise<unknown>,
): Promise<boolean> {
  if (!refresh) return true;
  try {
    await refresh();
    return true;
  } catch {
    return false;
  }
}

export async function sendWorkshopMutation<Result>(input: Readonly<{
  pathname: string;
  method?: 'DELETE' | 'POST' | 'PUT';
  body: unknown;
  responseSchema: z.ZodType<Result>;
  operationLabel?: string;
}>): Promise<Result> {
  const label = input.operationLabel ?? 'Workshop 操作';
  const endpoint = new URL(input.pathname, window.location.origin);
  if (endpoint.origin !== window.location.origin) {
    throw new WorkshopMutationError(`${label}只能发送到当前站点`);
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: input.method ?? 'POST',
      mode: 'same-origin',
      credentials: 'same-origin',
      cache: 'no-store',
      referrer: window.location.href,
      referrerPolicy: 'same-origin',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
      },
      body: JSON.stringify(input.body),
    });
    // Browsers attach the protected Origin header to this same-origin mutation;
    // application code cannot forge that header.
  } catch {
    throw new WorkshopMutationError(
      '网络连接失败，操作结果尚未确认，请使用相同内容重试',
      null,
      null,
      true,
    );
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    const outcomeUnknown = response.ok || response.status >= 500;
    throw new WorkshopMutationError(
      outcomeUnknown
        ? mutationOutcomeUnknownMessage
        : '服务器返回了无法识别的响应，请重新读取状态',
      response.status,
      null,
      outcomeUnknown,
      readWorkshopFailureId(response.headers),
    );
  }

  if (!response.ok) {
    const error = workshopMutationErrorSchema.safeParse(payload);
    const outcomeUnknown = error.success
      ? error.data.data.outcomeUnknown === true
      : response.status >= 500;
    throw new WorkshopMutationError(
      outcomeUnknown
        ? mutationOutcomeUnknownMessage
        : error.success
          ? error.data.data.message
          : `${label}未完成，请重新读取状态`,
      response.status,
      error.success ? error.data.data.code ?? null : null,
      outcomeUnknown,
      readWorkshopFailureId(response.headers),
    );
  }

  const parsed = input.responseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new WorkshopMutationError(
      '服务器返回的状态不完整，请重新读取状态',
      response.status,
      null,
      true,
      readWorkshopFailureId(response.headers),
    );
  }
  return parsed.data;
}

'use client';

import { z } from 'zod';

export const WORKSHOP_MUTATION_HTTP_SCHEMA_VERSION = 1 as const;

export const workshopMutationErrorSchema = z.object({
  schemaVersion: z.literal(WORKSHOP_MUTATION_HTTP_SCHEMA_VERSION),
  data: z.object({
    code: z.string().min(1).max(96).optional(),
    message: z.string().min(1).max(256),
  }),
});

export class WorkshopMutationError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly outcomeUnknown = false,
  ) {
    super(message);
    this.name = 'WorkshopMutationError';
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
    throw new WorkshopMutationError(
      '服务器返回了无法识别的响应，请重新读取状态',
      response.status,
      null,
      response.ok,
    );
  }

  if (!response.ok) {
    const error = workshopMutationErrorSchema.safeParse(payload);
    throw new WorkshopMutationError(
      error.success ? error.data.data.message : `${label}未完成，请重新读取状态`,
      response.status,
      error.success ? error.data.data.code ?? null : null,
    );
  }

  const parsed = input.responseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new WorkshopMutationError(
      '服务器返回的状态不完整，请重新读取状态',
      response.status,
      null,
      true,
    );
  }
  return parsed.data;
}

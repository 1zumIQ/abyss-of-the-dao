import { z } from 'zod';

import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
} from '@daoyuan/workshop-observability/failure/contract';

export type WorkshopCloudflareQueueSendOptions = Readonly<{
  delaySeconds?: number;
}>;

const configurationSchema = z.strictObject({
  accountId: z.string().regex(/^[a-f0-9]{32}$/u),
  apiToken: z.string()
    .min(1)
    .max(65_536)
    .refine(value => !value.includes('\0')),
});
const queueResourceIdSchema = z.string()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/u);
const queueNameSchema = z.string()
  .min(1)
  .max(63)
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u);
const queueListResponseSchema = z.looseObject({
  success: z.literal(true),
  result: z.array(z.looseObject({
    queue_id: queueResourceIdSchema,
    queue_name: queueNameSchema,
  })),
  result_info: z.looseObject({
    page: z.number().int().positive().optional(),
    total_pages: z.number().int().positive().optional(),
  }).optional(),
});
const queuePushResponseSchema = z.looseObject({ success: z.literal(true) });

type WorkshopCloudflareQueueApiConfiguration = z.output<
  typeof configurationSchema
>;

const errorMessages = Object.freeze({
  QUEUE_CONFIGURATION_INVALID: 'Cloudflare Queue configuration is invalid',
  QUEUE_INVENTORY_REQUEST_FAILED: 'Cloudflare Queue API request failed',
  QUEUE_INVENTORY_RESPONSE_INVALID: 'Cloudflare Queue inventory is invalid',
  QUEUE_INVENTORY_UNAVAILABLE: 'Cloudflare Queue is unavailable',
  QUEUE_PUSH_FORBIDDEN: 'Cloudflare Queue API request failed',
  QUEUE_PUSH_REQUEST_FAILED: 'Cloudflare Queue API request failed',
  QUEUE_PUSH_RESPONSE_INVALID: 'Cloudflare Queue response is invalid',
} as const);
type QueueApiErrorCode = keyof typeof errorMessages;
type QueueApiErrorPhase = 'configuration' | 'inventory' | 'push';

const unknownQueueFailure = Object.freeze({
  kind: 'UnknownFailure',
} satisfies SanitizedWorkshopError);
const errorIdentities = new WeakSet<object>();
const errorProjections = new WeakMap<object, SanitizedWorkshopError>();

class WorkshopCloudflareQueueApiError extends Error {
  constructor(
    code: QueueApiErrorCode,
    phase: QueueApiErrorPhase,
    providerStatus?: number,
    message?: string,
    options?: ErrorOptions,
  ) {
    super(message ?? errorMessages[code], options);
    this.name = 'WorkshopCloudflareQueueApiError';
    errorIdentities.add(this);
    const projection = sanitizedWorkshopErrorSchema.safeParse({
      kind: 'WorkshopCloudflareQueueApiError',
      code,
      phase,
      ...(providerStatus === undefined ? {} : { providerStatus }),
    });
    errorProjections.set(
      this,
      projection.success ? Object.freeze(projection.data) : unknownQueueFailure,
    );
  }
}

function queueApiError(
  code: QueueApiErrorCode,
  phase: QueueApiErrorPhase,
  providerStatus?: number,
): WorkshopCloudflareQueueApiError {
  return new WorkshopCloudflareQueueApiError(
    code,
    phase,
    providerStatus,
  );
}

export function projectWorkshopCloudflareQueueApiFailure(
  error: unknown,
): SanitizedWorkshopError {
  try {
    if (
      typeof error !== 'object'
      || error === null
      || !errorIdentities.has(error)
    ) return unknownQueueFailure;
    return errorProjections.get(error) ?? unknownQueueFailure;
  } catch {
    return unknownQueueFailure;
  }
}

function parseConfiguration(
  input: WorkshopCloudflareQueueApiConfiguration,
): WorkshopCloudflareQueueApiConfiguration {
  const parsed = configurationSchema.safeParse(input);
  if (!parsed.success) {
    throw queueApiError('QUEUE_CONFIGURATION_INVALID', 'configuration');
  }
  return parsed.data;
}

async function cloudflareApiJson(
  url: URL,
  init: RequestInit,
  apiToken: string,
  phase: 'inventory' | 'push',
  fetchImplementation: typeof fetch,
): Promise<Readonly<{ data: unknown; providerStatus: number }>> {
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${apiToken}`);
    response = await fetchImplementation(url, {
      ...init,
      redirect: 'error',
      headers,
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw queueApiError(
      phase === 'inventory'
        ? 'QUEUE_INVENTORY_REQUEST_FAILED'
        : 'QUEUE_PUSH_REQUEST_FAILED',
      phase,
    );
  }
  if (!response.ok || response.redirected) {
    throw queueApiError(
      phase === 'push' && (response.status === 401 || response.status === 403)
        ? 'QUEUE_PUSH_FORBIDDEN'
        : phase === 'inventory'
          ? 'QUEUE_INVENTORY_REQUEST_FAILED'
          : 'QUEUE_PUSH_REQUEST_FAILED',
      phase,
      response.status,
    );
  }
  try {
    return Object.freeze({
      data: await response.json(),
      providerStatus: response.status,
    });
  } catch {
    throw queueApiError(
      phase === 'inventory'
        ? 'QUEUE_INVENTORY_RESPONSE_INVALID'
        : 'QUEUE_PUSH_RESPONSE_INVALID',
      phase,
      response.status,
    );
  }
}

export async function resolveWorkshopCloudflareQueueId(
  configurationInput: WorkshopCloudflareQueueApiConfiguration,
  queueNameInput: string,
  fetchImplementation: typeof fetch = fetch,
): Promise<string> {
  const configuration = parseConfiguration(configurationInput);
  const queueName = queueNameSchema.parse(queueNameInput);
  const url = new URL(
    `https://api.cloudflare.com/client/v4/accounts/${configuration.accountId}/queues`,
  );
  url.searchParams.set('per_page', '1000');
  const response = await cloudflareApiJson(
    url,
    { method: 'GET' },
    configuration.apiToken,
    'inventory',
    fetchImplementation,
  );
  const parsed = queueListResponseSchema.safeParse(response.data);
  if (!parsed.success) {
    throw queueApiError(
      'QUEUE_INVENTORY_RESPONSE_INVALID',
      'inventory',
      response.providerStatus,
    );
  }
  const matches = parsed.data.result.filter(
    queue => queue.queue_name === queueName,
  );
  if (
    matches.length !== 1
    || (parsed.data.result_info?.page !== undefined
      && parsed.data.result_info.page !== 1)
    || (parsed.data.result_info?.total_pages !== undefined
      && parsed.data.result_info.total_pages !== 1)
  ) {
    throw queueApiError(
      'QUEUE_INVENTORY_UNAVAILABLE',
      'inventory',
      response.providerStatus,
    );
  }
  return matches[0]!.queue_id;
}

export async function pushWorkshopCloudflareQueueMessage(
  configurationInput: WorkshopCloudflareQueueApiConfiguration,
  queueIdInput: string,
  payload: unknown,
  options: WorkshopCloudflareQueueSendOptions = {},
  fetchImplementation: typeof fetch = fetch,
): Promise<void> {
  const configuration = parseConfiguration(configurationInput);
  const queueId = queueResourceIdSchema.parse(queueIdInput);
  const url = new URL(
    `https://api.cloudflare.com/client/v4/accounts/${configuration.accountId}`
      + `/queues/${queueId}/messages`,
  );
  const response = await cloudflareApiJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      body: payload,
      content_type: 'json',
      ...(options.delaySeconds === undefined
        ? {}
        : { delay_seconds: options.delaySeconds }),
    }),
  }, configuration.apiToken, 'push', fetchImplementation);
  if (!queuePushResponseSchema.safeParse(response.data).success) {
    throw queueApiError(
      'QUEUE_PUSH_RESPONSE_INVALID',
      'push',
      response.providerStatus,
    );
  }
}

export async function sendWorkshopCloudflareQueueMessage(
  configuration: WorkshopCloudflareQueueApiConfiguration,
  queueName: string,
  payload: unknown,
  options: WorkshopCloudflareQueueSendOptions = {},
  fetchImplementation: typeof fetch = fetch,
): Promise<void> {
  const queueId = await resolveWorkshopCloudflareQueueId(
    configuration,
    queueName,
    fetchImplementation,
  );
  await pushWorkshopCloudflareQueueMessage(
    configuration,
    queueId,
    payload,
    options,
    fetchImplementation,
  );
}

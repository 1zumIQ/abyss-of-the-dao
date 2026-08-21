import 'server-only';

import { z } from 'zod';

import type { WorkshopCleanupOutboxTopic } from '@/modules/cleanup/domain';
import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
} from '@/platform/observability';

import { workshopCleanupQueueNames } from '../cleanup-queue-topology';

type CleanupQueueSendOptions = Readonly<{
  delaySeconds?: number;
}>;

const developmentQueueConfigurationSchema = z.strictObject({
  accountId: z.string().regex(/^[a-f0-9]{32}$/u),
  apiToken: z.string()
    .min(1)
    .max(65_536)
    .refine((value) => !value.includes('\0')),
});

const queueResourceIdSchema = z.string()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/u);
const queueNameSchema = z.string()
  .min(1)
  .max(63)
  .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/u);
const cloudflareQueueListResponseSchema = z.looseObject({
  success: z.literal(true),
  result: z.array(z.looseObject({
    queue_id: queueResourceIdSchema,
    queue_name: queueNameSchema,
  })),
  result_info: z.looseObject({
    count: z.number().int().nonnegative().optional(),
    page: z.number().int().positive().optional(),
    total_count: z.number().int().nonnegative().optional(),
    total_pages: z.number().int().positive().optional(),
  }).optional(),
});
const cloudflareQueuePushResponseSchema = z.looseObject({
  success: z.literal(true),
});

type DevelopmentQueueConfiguration = z.output<
  typeof developmentQueueConfigurationSchema
>;

const developmentQueueErrorCodeSchema = z.enum([
  'DEVELOPMENT_QUEUE_CONFIGURATION_INVALID',
  'QUEUE_INVENTORY_REQUEST_FAILED',
  'QUEUE_INVENTORY_RESPONSE_INVALID',
  'QUEUE_INVENTORY_UNAVAILABLE',
  'QUEUE_PUSH_FORBIDDEN',
  'QUEUE_PUSH_REQUEST_FAILED',
  'QUEUE_PUSH_RESPONSE_INVALID',
]);
const developmentQueueErrorPhaseSchema = z.enum([
  'configuration',
  'inventory',
  'push',
]);
type DevelopmentQueueErrorCode = z.infer<
  typeof developmentQueueErrorCodeSchema
>;
type DevelopmentQueueErrorPhase = z.infer<
  typeof developmentQueueErrorPhaseSchema
>;

const developmentQueueErrorIdentities = new WeakSet<object>();

class WorkshopDevelopmentCleanupQueueError extends Error {
  constructor(
    readonly code: DevelopmentQueueErrorCode,
    readonly phase: DevelopmentQueueErrorPhase,
    readonly providerStatus?: number,
    message?: string,
  ) {
    super(message ?? (code === 'DEVELOPMENT_QUEUE_CONFIGURATION_INVALID'
      ? 'Cloudflare development Queue configuration is invalid'
      : code === 'QUEUE_INVENTORY_RESPONSE_INVALID'
        ? 'Cloudflare development Queue inventory is invalid'
        : code === 'QUEUE_INVENTORY_UNAVAILABLE'
          ? 'Cloudflare development Queue is unavailable'
          : code === 'QUEUE_PUSH_RESPONSE_INVALID'
            ? 'Cloudflare development Queue response is invalid'
            : 'Cloudflare Queue API request failed'));
    this.name = 'WorkshopDevelopmentCleanupQueueError';
    developmentQueueErrorIdentities.add(this);
  }
}

function developmentQueueError(
  code: DevelopmentQueueErrorCode,
  phase: DevelopmentQueueErrorPhase,
  providerStatus?: number,
  message?: string,
): WorkshopDevelopmentCleanupQueueError {
  return new WorkshopDevelopmentCleanupQueueError(
    code,
    phase,
    providerStatus,
    message,
  );
}

export function projectWorkshopCleanupQueueFailure(
  error: unknown,
): SanitizedWorkshopError {
  if (
    typeof error !== 'object'
    || error === null
    || !developmentQueueErrorIdentities.has(error)
  ) {
    return Object.freeze({ kind: 'UnknownFailure' });
  }
  const candidate = error as WorkshopDevelopmentCleanupQueueError;
  const code = developmentQueueErrorCodeSchema.safeParse(candidate.code);
  const phase = developmentQueueErrorPhaseSchema.safeParse(candidate.phase);
  if (!code.success || !phase.success) {
    return Object.freeze({ kind: 'UnknownFailure' });
  }
  const parsed = sanitizedWorkshopErrorSchema.safeParse({
    kind: 'WorkshopDevelopmentCleanupQueueError',
    code: code.data,
    phase: phase.data,
    ...(candidate.providerStatus === undefined
      ? {}
      : { providerStatus: candidate.providerStatus }),
  });
  return parsed.success
    ? Object.freeze(parsed.data)
    : Object.freeze({ kind: 'UnknownFailure' });
}

function developmentQueueConfiguration(): DevelopmentQueueConfiguration {
  const parsed = developmentQueueConfigurationSchema.safeParse({
    accountId: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID,
    apiToken: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN,
  });
  if (!parsed.success) {
    throw developmentQueueError(
      'DEVELOPMENT_QUEUE_CONFIGURATION_INVALID',
      'configuration',
    );
  }
  return parsed.data;
}

async function cloudflareApiJson(
  url: URL,
  init: RequestInit,
  apiToken: string,
  phase: 'inventory' | 'push',
): Promise<Readonly<{ data: unknown; providerStatus: number }>> {
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${apiToken}`);
    response = await fetch(url, {
      ...init,
      redirect: 'error',
      headers,
    });
  } catch {
    throw developmentQueueError(
      phase === 'inventory'
        ? 'QUEUE_INVENTORY_REQUEST_FAILED'
        : 'QUEUE_PUSH_REQUEST_FAILED',
      phase,
    );
  }
  if (!response.ok) {
    throw developmentQueueError(
      phase === 'push' && (response.status === 401 || response.status === 403)
        ? 'QUEUE_PUSH_FORBIDDEN'
        : phase === 'inventory'
          ? 'QUEUE_INVENTORY_REQUEST_FAILED'
          : 'QUEUE_PUSH_REQUEST_FAILED',
      phase,
      response.status,
      'Cloudflare Queue API request failed',
    );
  }
  try {
    return Object.freeze({
      data: await response.json(),
      providerStatus: response.status,
    });
  } catch {
    throw developmentQueueError(
      phase === 'inventory'
        ? 'QUEUE_INVENTORY_RESPONSE_INVALID'
        : 'QUEUE_PUSH_RESPONSE_INVALID',
      phase,
      response.status,
      'Cloudflare Queue API request failed',
    );
  }
}

async function findPreviewQueueId(
  configuration: DevelopmentQueueConfiguration,
  topic: WorkshopCleanupOutboxTopic,
): Promise<string> {
  const url = new URL(
    `https://api.cloudflare.com/client/v4/accounts/${configuration.accountId}/queues`,
  );
  url.searchParams.set('per_page', '1000');
  const response = await cloudflareApiJson(
    url,
    { method: 'GET' },
    configuration.apiToken,
    'inventory',
  );
  const parsed = cloudflareQueueListResponseSchema.safeParse(
    response.data,
  );
  if (!parsed.success) {
    throw developmentQueueError(
      'QUEUE_INVENTORY_RESPONSE_INVALID',
      'inventory',
      response.providerStatus,
    );
  }
  const expectedName = workshopCleanupQueueNames.preview[topic];
  const matches = parsed.data.result.filter(
    (queue) => queue.queue_name === expectedName,
  );
  if (
    matches.length !== 1
    || (
      parsed.data.result_info?.total_pages !== undefined
      && parsed.data.result_info.total_pages !== 1
    )
  ) {
    throw developmentQueueError(
      'QUEUE_INVENTORY_UNAVAILABLE',
      'inventory',
    );
  }
  return matches[0]!.queue_id;
}

export async function sendWorkshopCleanupQueueMessage(
  topic: WorkshopCleanupOutboxTopic,
  payload: unknown,
  options: CleanupQueueSendOptions = {},
): Promise<void> {
  const configuration = developmentQueueConfiguration();
  const queueId = await findPreviewQueueId(configuration, topic);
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
  }, configuration.apiToken, 'push');
  const parsed = cloudflareQueuePushResponseSchema.safeParse(
    response.data,
  );
  if (!parsed.success) {
    throw developmentQueueError(
      'QUEUE_PUSH_RESPONSE_INVALID',
      'push',
      response.providerStatus,
    );
  }
}

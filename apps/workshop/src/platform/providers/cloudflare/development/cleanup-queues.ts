import 'server-only';

import { z } from 'zod';

import type { WorkshopCleanupOutboxTopic } from '@/modules/cleanup/domain';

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

function developmentQueueConfiguration(): DevelopmentQueueConfiguration {
  const parsed = developmentQueueConfigurationSchema.safeParse({
    accountId: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID,
    apiToken: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN,
  });
  if (!parsed.success) {
    throw new Error('Cloudflare development Queue configuration is invalid');
  }
  return parsed.data;
}

async function cloudflareApiJson(
  url: URL,
  init: RequestInit,
  apiToken: string,
): Promise<unknown> {
  try {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${apiToken}`);
    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      headers,
    });
    if (!response.ok) throw new Error('Cloudflare Queue API request failed');
    return await response.json();
  } catch {
    throw new Error('Cloudflare Queue API request failed');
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
  const parsed = cloudflareQueueListResponseSchema.safeParse(
    await cloudflareApiJson(url, { method: 'GET' }, configuration.apiToken),
  );
  if (!parsed.success) {
    throw new Error('Cloudflare development Queue inventory is invalid');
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
    throw new Error('Cloudflare development Queue is unavailable');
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
  const parsed = cloudflareQueuePushResponseSchema.safeParse(
    await cloudflareApiJson(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        body: payload,
        content_type: 'json',
        ...(options.delaySeconds === undefined
          ? {}
          : { delay_seconds: options.delaySeconds }),
      }),
    }, configuration.apiToken),
  );
  if (!parsed.success) {
    throw new Error('Cloudflare development Queue response is invalid');
  }
}

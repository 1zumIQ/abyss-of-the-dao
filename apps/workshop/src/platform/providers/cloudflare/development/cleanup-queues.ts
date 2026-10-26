import 'server-only';

import type { WorkshopCleanupOutboxTopic } from '@daoyuan/database/workshop/cleanup-outbox/messages';

import { workshopCleanupQueueNames } from '../cleanup-queue-topology';
import {
  projectWorkshopCloudflareQueueApiFailure,
  sendWorkshopCloudflareQueueMessage,
  type WorkshopCloudflareQueueSendOptions,
} from '@/platform/cloudflare-queue-api';

function configuration() {
  return {
    accountId: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID ?? '',
    apiToken: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN ?? '',
  };
}

export const projectWorkshopCleanupQueueFailure =
  projectWorkshopCloudflareQueueApiFailure;

export async function sendWorkshopCleanupQueueMessage(
  topic: WorkshopCleanupOutboxTopic,
  payload: unknown,
  options: WorkshopCloudflareQueueSendOptions = {},
): Promise<void> {
  await sendWorkshopCloudflareQueueMessage(
    configuration(),
    workshopCleanupQueueNames.preview[topic],
    payload,
    options,
  );
}

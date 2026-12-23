import 'server-only';

import type { WorkshopCleanupOutboxTopic } from '@daoyuan/database/workshop/cleanup-outbox/messages';

import { workshopCleanupQueueNames } from '../cleanup-queue-topology';
import {
  sendWorkshopCloudflareQueueMessage,
  type WorkshopCloudflareQueueSendOptions,
} from '@/platform/cloudflare-queue-api';

import { readDevelopmentQueueConfiguration } from './queue-configuration';

export function sendWorkshopCleanupQueueMessage(
  topic: WorkshopCleanupOutboxTopic,
  payload: unknown,
  options: WorkshopCloudflareQueueSendOptions = {},
): Promise<void> {
  return sendWorkshopCloudflareQueueMessage(
    readDevelopmentQueueConfiguration(),
    workshopCleanupQueueNames.preview[topic],
    payload,
    options,
  );
}

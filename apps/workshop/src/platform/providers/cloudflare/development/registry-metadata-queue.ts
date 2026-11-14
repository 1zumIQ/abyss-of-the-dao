import 'server-only';

import type {
  RegistryMetadataQueueMessageV1,
} from '@daoyuan/registry/domain/metadata-queue-message';

import {
  sendWorkshopCloudflareQueueMessage,
  type WorkshopCloudflareQueueSendOptions,
} from '@/platform/cloudflare-queue-api';
import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';

function configuration() {
  return {
    accountId: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_ACCOUNT_ID ?? '',
    apiToken: process.env.DAOYUAN_WORKSHOP_DEVELOPMENT_QUEUE_API_TOKEN ?? '',
  };
}

export async function sendWorkshopRegistryMetadataQueueMessage(
  message: RegistryMetadataQueueMessageV1,
  options: WorkshopCloudflareQueueSendOptions = {},
): Promise<void> {
  await sendWorkshopCloudflareQueueMessage(
    configuration(),
    workshopRegistryMetadataQueueNames.preview,
    message,
    options,
  );
}

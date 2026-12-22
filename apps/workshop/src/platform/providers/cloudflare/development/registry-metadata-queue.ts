import 'server-only';

import type {
  RegistryMetadataQueueMessageV1,
} from '@daoyuan/registry/domain/metadata-queue-message';

import {
  sendWorkshopCloudflareQueueMessage,
  type WorkshopCloudflareQueueSendOptions,
} from '@/platform/cloudflare-queue-api';
import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';

import { readDevelopmentQueueConfiguration } from './queue-configuration';

export function sendWorkshopRegistryMetadataQueueMessage(
  message: RegistryMetadataQueueMessageV1,
  options: WorkshopCloudflareQueueSendOptions = {},
): Promise<void> {
  return sendWorkshopCloudflareQueueMessage(
    readDevelopmentQueueConfiguration(),
    workshopRegistryMetadataQueueNames.preview,
    message,
    options,
  );
}

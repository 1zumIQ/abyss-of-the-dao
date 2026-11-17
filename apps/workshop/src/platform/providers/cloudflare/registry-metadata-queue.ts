import 'server-only';

import { env } from 'cloudflare:workers';

import type {
  RegistryMetadataQueueMessageV1,
} from '@daoyuan/registry/domain/metadata-queue-message';

type WorkshopRegistryMetadataQueueSendOptions = Readonly<{
  delaySeconds?: number;
}>;

export async function sendWorkshopRegistryMetadataQueueMessage(
  message: RegistryMetadataQueueMessageV1,
  options: WorkshopRegistryMetadataQueueSendOptions = {},
): Promise<void> {
  const queue = env.WORKSHOP_REGISTRY_METADATA_QUEUE;
  if (queue === undefined) {
    throw new Error('Workshop Registry metadata Queue binding is unavailable');
  }
  await queue.send(message, options);
}

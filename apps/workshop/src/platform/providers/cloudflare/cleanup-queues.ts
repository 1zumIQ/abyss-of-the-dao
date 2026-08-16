import 'server-only';

import { env } from 'cloudflare:workers';

import type { WorkshopCleanupOutboxTopic } from '@/modules/cleanup/domain';

type CleanupQueueSendOptions = Readonly<{
  delaySeconds?: number;
}>;

function queueForTopic(topic: WorkshopCleanupOutboxTopic): Queue<unknown> {
  switch (topic) {
    case 'asset_expiry':
      return env.WORKSHOP_ASSET_EXPIRY_QUEUE;
    case 'asset_gc':
      return env.WORKSHOP_ASSET_GC_QUEUE;
    case 'publication_cleanup':
      return env.WORKSHOP_PUBLICATION_CLEANUP_QUEUE;
  }
}

export async function sendWorkshopCleanupQueueMessage(
  topic: WorkshopCleanupOutboxTopic,
  payload: unknown,
  options: CleanupQueueSendOptions = {},
): Promise<void> {
  const queue = queueForTopic(topic);
  await queue.send(payload, options);
}

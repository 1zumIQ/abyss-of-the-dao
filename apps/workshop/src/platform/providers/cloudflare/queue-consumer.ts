import 'server-only';

import { workshopQueueDelaySeconds } from '@daoyuan/database/workshop/cleanup-outbox/messages';

export type WorkshopCloudflareQueueMessage = Readonly<{
  id: string;
  body: unknown;
  attempts: number;
  ack: () => void;
  retry: (options?: Readonly<{ delaySeconds?: number }>) => void;
}>;

export type WorkshopCloudflareQueueBatch = Readonly<{
  queue: string;
  messages: readonly WorkshopCloudflareQueueMessage[];
}>;

/** The delay of a redelivery due in `waitMs`: at least a second, so a due message is not redelivered at once. */
export function workshopQueueRetryDelaySeconds(waitMs: number): number {
  if (!Number.isFinite(waitMs)) throw new TypeError('Workshop Queue retry time is invalid');
  return Math.max(1, workshopQueueDelaySeconds(waitMs));
}

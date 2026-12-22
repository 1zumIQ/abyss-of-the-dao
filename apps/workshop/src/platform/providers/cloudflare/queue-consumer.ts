import 'server-only';

const MAX_QUEUE_DELAY_SECONDS = 24 * 60 * 60;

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

export function retryWorkshopQueueUntil(
  targetAt: Date | string,
  now = Date.now(),
): number {
  const targetTime = targetAt instanceof Date
    ? targetAt.getTime()
    : Date.parse(targetAt);
  if (!Number.isFinite(targetTime) || !Number.isFinite(now)) {
    throw new TypeError('Workshop Queue retry time is invalid');
  }
  return Math.min(
    MAX_QUEUE_DELAY_SECONDS,
    Math.max(1, Math.ceil((targetTime - now) / 1_000)),
  );
}

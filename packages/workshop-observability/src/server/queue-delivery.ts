import 'server-only';

import type { WorkshopFailureContext } from '@daoyuan/workshop-observability/failure/contract';

import { isUpstreamWorkshopFailure } from './failure-phase';

/** What a Queue consumer knows about the delivery that failed. */
export type FailedQueueDelivery = Readonly<{
  /** The Queue's own message ID, the same on every redelivery. */
  messageId: string;
  /** 1 on the first delivery. */
  attempts: number;
  /** The queue's `max_retries`: a message is delivered once more than that before it is dead-lettered. */
  maxRetries: number;
  /** The durable request or outbox row the message names, when it names one. */
  workItemId?: string | undefined;
}>;

/**
 * The failure context of one Queue delivery whose message is redelivered. The
 * first delivery and the last one are errors; those between are warnings,
 * which Workers Logs keeps and Sentry does not receive. A delivery does not
 * know how an earlier one failed, so a redelivery that fails differently is a
 * warning until the message is dead-lettered.
 */
export function queueDeliveryFailure(
  error: unknown,
  { messageId, attempts, maxRetries, workItemId }: FailedQueueDelivery,
): Pick<WorkshopFailureContext, 'level' | 'attempt' | 'terminal' | 'workItemId' | 'retryable'> {
  const terminal = attempts > maxRetries;
  return {
    level: attempts === 1 || terminal ? 'error' : 'warning',
    attempt: attempts,
    terminal,
    workItemId: workItemId ?? messageId,
    // Redelivery is the consumer's policy; only a known outage says the work can succeed later.
    ...(isUpstreamWorkshopFailure(error) ? { retryable: true } : {}),
  };
}

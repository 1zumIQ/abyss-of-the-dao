import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { env } from 'cloudflare:workers';

import type { WorkshopCleanupOutboxTopic } from '@daoyuan/database/workshop/cleanup-outbox/messages';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';

type CleanupQueueSendOptions = Readonly<{
  delaySeconds?: number;
}>;

export function projectWorkshopCleanupQueueFailure(
  _error: unknown,
): SanitizedWorkshopError {
  return Object.freeze({ kind: 'UnknownFailure' });
}

function requireQueueBinding(
  queue: Queue<unknown> | undefined,
): Queue<unknown> {
  if (queue === undefined) {
    throw new Error('Workshop cleanup Queue binding is unavailable');
  }
  return queue;
}

function queueForTopic(topic: WorkshopCleanupOutboxTopic): Queue<unknown> {
  switch (topic) {
    case 'asset_expiry':
      return requireQueueBinding(env.WORKSHOP_ASSET_EXPIRY_QUEUE);
    case 'asset_gc':
      return requireQueueBinding(env.WORKSHOP_ASSET_GC_QUEUE);
    case 'publication_cleanup':
      return requireQueueBinding(env.WORKSHOP_PUBLICATION_CLEANUP_QUEUE);
    case 'script_review_report_cleanup':
      return requireQueueBinding(env.WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_QUEUE);
  }
}

export function sendWorkshopCleanupQueueMessage(
  topic: WorkshopCleanupOutboxTopic,
  payload: unknown,
  options: CleanupQueueSendOptions = {},
): Promise<void> {
  return runPromise(Effect.asVoid(portStep(() => queueForTopic(topic).send(payload, options))));
}

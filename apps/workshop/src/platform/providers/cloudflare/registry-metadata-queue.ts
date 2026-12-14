import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { env } from 'cloudflare:workers';

import type {
  RegistryMetadataQueueMessageV1,
} from '@daoyuan/registry/domain/metadata-queue-message';

type WorkshopRegistryMetadataQueueSendOptions = Readonly<{
  delaySeconds?: number;
}>;

export function sendWorkshopRegistryMetadataQueueMessage(
  message: RegistryMetadataQueueMessageV1,
  options: WorkshopRegistryMetadataQueueSendOptions = {},
): Promise<void> {
  return runPromise(Effect.asVoid(portStep(() => {
    const queue = env.WORKSHOP_REGISTRY_METADATA_QUEUE;
    if (queue === undefined) {
      throw new Error('Workshop Registry metadata Queue binding is unavailable');
    }
    return queue.send(message, options);
  })));
}

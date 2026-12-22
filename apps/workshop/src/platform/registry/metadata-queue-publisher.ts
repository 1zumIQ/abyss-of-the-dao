import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { sendWorkshopRegistryMetadataQueueMessage } from '#workshop/provider/registry-metadata-queue';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@daoyuan/registry/domain/metadata-queue-message';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

export function publishWorkshopRegistryMetadataQueueMessage(
  data: RegistryMetadataQueueMessageDataV1,
  options: Readonly<{ delaySeconds?: number }> = {},
): Promise<void> {
  return runPromise(portStep(() => sendWorkshopRegistryMetadataQueueMessage(
    registryMetadataQueueMessageCodec.encode(data),
    options,
  )));
}

/**
 * Starts the Queue handoff only after the owning request transaction returned.
 * The durable Registry request remains pending when transport is unavailable;
 * scheduled reconciliation will send another wake-up.
 */
export function deferWorkshopRegistryMetadataRequest(requestId: string): void {
  deferWorkshopTask(() => runPromise(portStep(() => publishWorkshopRegistryMetadataQueueMessage({
    kind: 'request_committed',
    requestId,
  })).pipe(Effect.catch((error) => Effect.sync(() => {
    reportWorkshopFailure(error, {
      boundary: 'next-request',
      subsystem: 'registry',
      operation: 'publish_registry_metadata_request',
      workItemId: requestId,
      retryable: true,
    });
  })))));
}

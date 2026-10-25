import 'server-only';

import { sendWorkshopRegistryMetadataQueueMessage } from '#workshop/provider/registry-metadata-queue';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import {
  registryMetadataQueueMessageCodec,
  type RegistryMetadataQueueMessageDataV1,
} from '@/modules/registry/domain/metadata-queue-message';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

export async function publishWorkshopRegistryMetadataQueueMessage(
  data: RegistryMetadataQueueMessageDataV1,
  options: Readonly<{ delaySeconds?: number }> = {},
): Promise<void> {
  await sendWorkshopRegistryMetadataQueueMessage(
    registryMetadataQueueMessageCodec.encode(data),
    options,
  );
}

/**
 * Starts the Queue handoff only after the owning request transaction returned.
 * The durable Registry request remains pending when transport is unavailable;
 * scheduled reconciliation will send another wake-up.
 */
export function deferWorkshopRegistryMetadataRequest(requestId: string): void {
  deferWorkshopTask(async () => {
    try {
      await publishWorkshopRegistryMetadataQueueMessage({
        kind: 'request_committed',
        requestId,
      });
    } catch (error) {
      reportWorkshopFailure(error, {
        boundary: 'next-request',
        subsystem: 'registry',
        operation: 'publish_registry_metadata_request',
        requestId,
        retryable: true,
      });
    }
  });
}

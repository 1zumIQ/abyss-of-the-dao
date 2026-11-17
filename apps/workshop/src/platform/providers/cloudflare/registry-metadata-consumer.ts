import 'server-only';

import {
  consumeRegistryMetadataQueueBatch,
  type RegistryMetadataQueueConsumerBindings,
} from '@daoyuan/registry/server/publication/metadata-queue-consumer';

import type { WorkshopCloudflareQueueBatch } from './queue-consumer';
import { workshopRegistryMetadataQueueNames } from '@/platform/registry-metadata-queue-topology';
import { projectWorkshopCloudflareMaintenanceRequestFailure } from './maintenance-request';

/**
 * Hands this environment's Registry Queue batch to Registry's consumer, whose
 * consumer page refresh runs through the internal maintenance request.
 * Returns false for any other queue.
 */
export async function routeWorkshopRegistryMetadataQueueBatch(
  batch: WorkshopCloudflareQueueBatch,
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
  bindings: Omit<RegistryMetadataQueueConsumerBindings, 'projectRefreshFailure'>,
): Promise<boolean> {
  const deploymentEnvironment = environment.DAOYUAN_ENVIRONMENT;
  if (deploymentEnvironment !== 'preview' && deploymentEnvironment !== 'production') {
    throw new Error('Workshop Registry Queue environment is invalid');
  }
  if (batch.queue !== workshopRegistryMetadataQueueNames[deploymentEnvironment]) return false;
  await consumeRegistryMetadataQueueBatch(batch.messages, {
    ...bindings,
    projectRefreshFailure: projectWorkshopCloudflareMaintenanceRequestFailure,
  });
  return true;
}

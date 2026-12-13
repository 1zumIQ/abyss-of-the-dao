import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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
export function routeWorkshopRegistryMetadataQueueBatch(
  batch: WorkshopCloudflareQueueBatch,
  environment: Readonly<{ DAOYUAN_ENVIRONMENT?: string }>,
  bindings: Omit<RegistryMetadataQueueConsumerBindings, 'projectRefreshFailure'>,
): Promise<boolean> {
  return runPromise(Effect.gen(function* () {
    const deploymentEnvironment = environment.DAOYUAN_ENVIRONMENT;
    if (deploymentEnvironment !== 'preview' && deploymentEnvironment !== 'production') {
      return yield* Effect.fail(new Error('Workshop Registry Queue environment is invalid'));
    }
    if (batch.queue !== workshopRegistryMetadataQueueNames[deploymentEnvironment]) return false;
    yield* portStep(() => consumeRegistryMetadataQueueBatch(batch.messages, {
      ...bindings,
      projectRefreshFailure: projectWorkshopCloudflareMaintenanceRequestFailure,
    }));
    return true;
  }));
}

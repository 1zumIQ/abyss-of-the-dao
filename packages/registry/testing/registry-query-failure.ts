import { noteWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import { WorkshopConsumerRegistryQueryError } from '../src/client/consumer-contracts';

/** A failed Registry query as its session hands it on: already filed, so a surface only shows it. */
export function registryQueryFailure(): WorkshopConsumerRegistryQueryError {
  const failure = new WorkshopConsumerRegistryQueryError('REGISTRY_NOT_READY');
  noteWorkshopClientFailure(failure, { subsystem: 'registry', operation: 'query_consumer_registry' });
  return failure;
}

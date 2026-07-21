import 'server-only';

import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import { resolveWorkshopRuntimeDatabaseConfig } from '@/platform/database/server';

import {
  createDrizzleRegistryAvailabilityGovernanceProducer,
} from './drizzle-governance-producer';
import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';
import type {
  RegistryAvailabilityGovernanceProducer,
} from './governance-producer';

/**
 * Narrow composition boundary used by identity/profile transactions. It owns
 * no remote clients or signing secrets and resolves database configuration
 * only when the caller first needs the producer.
 */
export function createWorkshopRegistryAvailabilityGovernanceProducer(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction> {
  const databaseConfig = resolveWorkshopRuntimeDatabaseConfig(environment);
  return createDrizzleRegistryAvailabilityGovernanceProducer({
    environment: databaseConfig.environment,
    publication: createDrizzleRegistryPublicationPersistence(),
  });
}

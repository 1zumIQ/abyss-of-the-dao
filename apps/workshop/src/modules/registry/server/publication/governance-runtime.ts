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
  let producer:
  RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction>
  | undefined;

  function getProducer():
  RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction> {
    if (producer) return producer;
    const databaseConfig = resolveWorkshopRuntimeDatabaseConfig(environment);
    producer = createDrizzleRegistryAvailabilityGovernanceProducer({
      environment: databaseConfig.environment,
      publication: createDrizzleRegistryPublicationPersistence(),
    });
    return producer;
  }

  const lazyProducer: RegistryAvailabilityGovernanceProducer<
    WorkshopDatabaseTransaction
  > = Object.freeze({
    lockPackageWithdrawalReservation(
      transaction: WorkshopDatabaseTransaction,
      packageRecordId: string,
    ) {
      return getProducer().lockPackageWithdrawalReservation(
        transaction,
        packageRecordId,
      );
    },
    prepareCurrentPackageAvailability(
      transaction: WorkshopDatabaseTransaction,
      packageRecordId: string,
    ) {
      return getProducer().prepareCurrentPackageAvailability(
        transaction,
        packageRecordId,
      );
    },
    prepareCurrentReleaseAvailability(
      transaction: WorkshopDatabaseTransaction,
      input: Readonly<{ packageRecordId: string; releaseId: string }>,
    ) {
      return getProducer().prepareCurrentReleaseAvailability(
        transaction,
        input,
      );
    },
    prepareCurrentPublisherProfile(
      transaction: WorkshopDatabaseTransaction,
      publisherId: string,
    ) {
      return getProducer().prepareCurrentPublisherProfile(
        transaction,
        publisherId,
      );
    },
  });
  return lazyProducer;
}

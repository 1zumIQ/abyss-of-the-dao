import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { resolveWorkshopRuntimeDatabaseConfig } from '@/platform/database';

import {
  createDrizzleRegistryAvailabilityGovernanceProducer,
} from './drizzle-governance-producer';
import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';
import type {
  RegistryAvailabilityGovernanceProducer,
} from './governance-producer';

type Producer = RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction>;

/**
 * Narrow composition boundary used by identity/profile transactions. It owns
 * no remote clients or signing secrets and resolves database configuration
 * only when the caller first needs the producer.
 */
export function createWorkshopRegistryAvailabilityGovernanceProducer(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): Producer {
  let producer: Producer | undefined;
  const getProducer = () => producer ??= createDrizzleRegistryAvailabilityGovernanceProducer({
    environment: resolveWorkshopRuntimeDatabaseConfig(environment).environment,
    publication: createDrizzleRegistryPublicationPersistence(),
  });

  return Object.freeze({
    lockPackageWithdrawalReservation: (transaction, packageRecordId) => (
      getProducer().lockPackageWithdrawalReservation(transaction, packageRecordId)
    ),
    prepareCurrentPackageAvailability: (transaction, packageRecordId) => (
      getProducer().prepareCurrentPackageAvailability(transaction, packageRecordId)
    ),
    prepareCurrentReleaseAvailability: (transaction, input) => (
      getProducer().prepareCurrentReleaseAvailability(transaction, input)
    ),
    prepareCurrentPublisherProfile: (transaction, publisherId) => (
      getProducer().prepareCurrentPublisherProfile(transaction, publisherId)
    ),
  } satisfies Producer);
}

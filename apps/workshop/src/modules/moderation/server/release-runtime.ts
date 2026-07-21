import 'server-only';

import {
  workshopRequestIdentity,
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server';

import {
  createDrizzleWorkshopPackageReleaseModerationPersistence,
  createDrizzleWorkshopPackageReleaseReadPersistence,
} from './drizzle-release-persistence';
import {
  createWorkshopPackageReleaseModerationRequestService,
  createWorkshopPackageReleaseReadRequestService,
  type WorkshopPackageReleaseModerationRequestService,
  type WorkshopPackageReleaseReadRequestService,
} from './release-request-service';
import {
  createWorkshopPackageReleaseModerationService,
  createWorkshopPackageReleaseReadService,
} from './release-service';

export function createWorkshopPackageReleaseReadRuntime():
WorkshopPackageReleaseReadRequestService {
  return createWorkshopPackageReleaseReadRequestService(
    workshopRequestIdentity,
    createWorkshopPackageReleaseReadService<WorkshopDatabaseTransaction>(
      createDrizzleWorkshopPackageReleaseReadPersistence(),
    ),
  );
}

export function createWorkshopPackageReleaseModerationRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPackageReleaseModerationRequestService {
  const producer = createWorkshopRegistryAvailabilityGovernanceProducer(
    environment,
  );
  const moderation = createWorkshopPackageReleaseModerationService<
    WorkshopDatabaseTransaction
  >(createDrizzleWorkshopPackageReleaseModerationPersistence(producer));
  return createWorkshopPackageReleaseModerationRequestService(
    workshopRequestIdentity,
    moderation,
  );
}

let runtime: WorkshopPackageReleaseModerationRequestService | undefined;
let readRuntime: WorkshopPackageReleaseReadRequestService | undefined;

/** Release read adapters are composed only after the Workshop zone gate passes. */
export function getWorkshopPackageReleaseReadRequestService():
WorkshopPackageReleaseReadRequestService {
  readRuntime ??= createWorkshopPackageReleaseReadRuntime();
  return readRuntime;
}

/** Release moderation adapters are composed only after the Workshop zone gate passes. */
export function getWorkshopPackageReleaseModerationRequestService():
WorkshopPackageReleaseModerationRequestService {
  runtime ??= createWorkshopPackageReleaseModerationRuntime();
  return runtime;
}

import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server/governance';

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

export function createWorkshopPackageReleaseReadRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPackageReleaseReadRequestService {
  return createWorkshopPackageReleaseReadRequestService(
    requestIdentity,
    createWorkshopPackageReleaseReadService<WorkshopDatabaseTransaction>(
      createDrizzleWorkshopPackageReleaseReadPersistence(),
    ),
  );
}

export function createWorkshopPackageReleaseModerationRuntime(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopPackageReleaseModerationRequestService {
  const producer = createWorkshopRegistryAvailabilityGovernanceProducer(
    environment,
  );
  const moderation = createWorkshopPackageReleaseModerationService<
    WorkshopDatabaseTransaction
  >(createDrizzleWorkshopPackageReleaseModerationPersistence(producer));
  return createWorkshopPackageReleaseModerationRequestService(
    requestIdentity,
    moderation,
  );
}

let runtime: WorkshopPackageReleaseModerationRequestService | undefined;
let readRuntime: WorkshopPackageReleaseReadRequestService | undefined;

/** Release read adapters are composed only after the Workshop zone gate passes. */
export function getWorkshopPackageReleaseReadRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPackageReleaseReadRequestService {
  readRuntime ??= createWorkshopPackageReleaseReadRuntime(requestIdentity);
  return readRuntime;
}

/** Release moderation adapters are composed only after the Workshop zone gate passes. */
export function getWorkshopPackageReleaseModerationRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopPackageReleaseModerationRequestService {
  runtime ??= createWorkshopPackageReleaseModerationRuntime(requestIdentity);
  return runtime;
}

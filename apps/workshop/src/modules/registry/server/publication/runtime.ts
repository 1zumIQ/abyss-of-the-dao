import 'server-only';

import {
  readWorkshopDymodSigningConfiguration,
} from '@/modules/dymod/server';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server';
import type {
  WorkshopRegistryPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import {
  assertWorkshopPublicationSigningKeyIsolation,
  createDrizzleWorkshopPublicationPersistence,
  resolveWorkshopPublicationRuntimeConfiguration,
} from '@/modules/publication/server';
import {
  createVercelBlobPlatform,
  createVercelRegistryCurrentPointerStore,
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server';
import { resolveWorkshopRuntimeDatabaseConfig, withWorkshopDb } from '@/platform/database/server';

import {
  loadPublishedWorkshopRegistryCardCatalog,
  loadPublishedWorkshopRegistryReviewedCardCatalog,
} from '../card-catalog';
import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';
export {
  createWorkshopRegistryAvailabilityGovernanceProducer,
} from './governance-runtime';
import type { WorkshopRegistryMetadataQueueDrainer } from './metadata-queue';
import {
  createWorkshopRegistryMaintenanceService,
  type WorkshopRegistryMaintenanceService,
} from './maintenance';
import {
  createWorkshopRegistryPublicationService,
} from './service';

export type WorkshopRegistryPublicationRuntime = Readonly<{
  stepService: WorkshopRegistryPublicationWorkflowStepService;
  metadataQueueDrainer: WorkshopRegistryMetadataQueueDrainer;
  maintenanceService: WorkshopRegistryMaintenanceService;
}>;

export function createWorkshopRegistryPublicationRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryPublicationRuntime {
  const publication = resolveWorkshopPublicationRuntimeConfiguration(environment);
  const database = resolveWorkshopRuntimeDatabaseConfig(environment);
  const blob = resolveWorkshopRuntimeBlobConfig(environment);
  const signing = readWorkshopDymodSigningConfiguration(environment);

  if (
    database.environment !== publication.environment
    || blob.environment !== publication.environment
    || signing.signingKeys.trustDomain !== publication.trustDomain
    || signing.trustedPublicKeys.trustDomain !== publication.trustDomain
  ) {
    throw new Error(
      'Workshop Registry publication runtime environment isolation is invalid',
    );
  }

  assertWorkshopPublicationSigningKeyIsolation(signing.signingKeys, environment);

  const loadCardManifests = async () => (
    await loadPublishedWorkshopRegistryCardCatalog()
  ).map(({ manifest }) => manifest);
  const service = createWorkshopRegistryPublicationService<
    WorkshopDatabaseTransaction
  >({
    registryPersistence: createDrizzleRegistryPublicationPersistence(),
    publicationPersistence: createDrizzleWorkshopPublicationPersistence(),
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    blobPlatform: createVercelBlobPlatform(blob),
    currentPointerStore: createVercelRegistryCurrentPointerStore(blob),
    signingKeys: signing.signingKeys,
    trustedPublicKeys: signing.trustedPublicKeys,
    contentBaseUrl: `${publication.publicOrigin}/`,
    loadCardManifests,
  });
  const maintenanceService = createWorkshopRegistryMaintenanceService({
    publication: service,
    loadCardManifests: async () => (
      await loadPublishedWorkshopRegistryReviewedCardCatalog()
    ).map(({ envelope }) => envelope),
  });

  return Object.freeze({
    stepService: service,
    metadataQueueDrainer: service,
    maintenanceService,
  });
}

let runtime: WorkshopRegistryPublicationRuntime | undefined;

/** Registry publication secrets and remote clients are resolved lazily. */
export function getWorkshopRegistryPublicationRuntime():
WorkshopRegistryPublicationRuntime {
  runtime ??= createWorkshopRegistryPublicationRuntime();
  return runtime;
}

export function getWorkshopRegistryPublicationWorkflowStepService():
WorkshopRegistryPublicationWorkflowStepService {
  return getWorkshopRegistryPublicationRuntime().stepService;
}

export function getWorkshopRegistryMetadataQueueDrainer():
WorkshopRegistryMetadataQueueDrainer {
  return getWorkshopRegistryPublicationRuntime().metadataQueueDrainer;
}

export function getWorkshopRegistryMaintenanceService():
WorkshopRegistryMaintenanceService {
  return getWorkshopRegistryPublicationRuntime().maintenanceService;
}

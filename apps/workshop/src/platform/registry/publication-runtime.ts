import 'server-only';

import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import type { WorkshopDymodSigningConfiguration } from '@daoyuan/domain/dymod/signing';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type {
  WorkshopRegistryPublicationRecoveryService,
  WorkshopRegistryPublicationWorkflowStepService,
} from '@daoyuan/publication/domain';
import type {
  WorkshopPublicationPersistence,
} from '@daoyuan/publication/server/persistence';
import {
  createWorkshopBlobPlatform,
  createWorkshopRegistryCurrentPointerStore,
  type resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';
import { withWorkshopDb } from '@/platform/database';

import {
  loadPublishedWorkshopRegistryCardCatalog,
  loadPublishedWorkshopRegistryReviewedCardCatalog,
} from '@daoyuan/registry/server/card-catalog';
import { createDrizzleRegistryPublicationPersistence } from '@daoyuan/registry/server/publication/drizzle-persistence';
import type { WorkshopRegistryMetadataQueueDrainer } from '@daoyuan/registry/server/publication/metadata-queue';
import {
  createWorkshopRegistryMaintenanceService,
  type WorkshopRegistryMaintenanceService,
} from '@daoyuan/registry/server/publication/maintenance';
import type { WorkshopRegistryPublicationBusinessPort } from '@daoyuan/registry/server/publication/publication-context';
import { createWorkshopRegistryPublicationService } from '@daoyuan/registry/server/publication/service';
import type { WorkshopRegistryConsumerCacheInvalidationService } from '@daoyuan/registry/server/publication/consumer-cache-invalidation';

export type WorkshopRegistryPublicationRuntime = Readonly<{
  stepService: WorkshopRegistryPublicationWorkflowStepService;
  recoveryService: WorkshopRegistryPublicationRecoveryService;
  metadataQueueDrainer: WorkshopRegistryMetadataQueueDrainer;
  maintenanceService: WorkshopRegistryMaintenanceService;
  cacheInvalidationService: WorkshopRegistryConsumerCacheInvalidationService;
}>;

/**
 * Publication resolves and cross-checks these runtime components before it
 * composes Registry publication.
 */
type WorkshopRegistryPublicationCompositionPort = Readonly<{
  publicOrigin: string;
  blob: ReturnType<typeof resolveWorkshopBlobProviderConfig>;
  signing: WorkshopDymodSigningConfiguration;
  publicationPersistence: WorkshopPublicationPersistence<
    WorkshopDatabaseTransaction
  >;
  publicationBusiness: WorkshopRegistryPublicationBusinessPort;
}>;

export function createWorkshopRegistryPublicationRuntime(
  publication: WorkshopRegistryPublicationCompositionPort,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryPublicationRuntime {
  const { blob, signing } = publication;
  const loadCardManifests = async () => (
    await loadPublishedWorkshopRegistryCardCatalog()
  ).map(({ manifest }) => manifest);
  const service = createWorkshopRegistryPublicationService<
    WorkshopDatabaseTransaction
  >({
    registryPersistence: createDrizzleRegistryPublicationPersistence(),
    publicationPersistence: publication.publicationPersistence,
    publicationBusiness: publication.publicationBusiness,
    runTransaction: (operation) => withWorkshopDb(
      (workshopDatabase) => workshopDatabase.transaction(operation),
      environment,
    ),
    blobPlatform: createWorkshopBlobPlatform(blob),
    currentPointerStore: createWorkshopRegistryCurrentPointerStore(blob),
    signingKeys: signing.signingKeys,
    trustedPublicKeys: signing.trustedPublicKeys,
    contentBaseUrl: `${publication.publicOrigin}/`,
    loadCardManifests,
    deferCleanupOutbox: outboxId => deferWorkshopCleanupOutbox(outboxId, environment),
  });
  const maintenanceService = createWorkshopRegistryMaintenanceService({
    publication: service,
    loadCardManifests: async () => (
      await loadPublishedWorkshopRegistryReviewedCardCatalog()
    ).map(({ envelope }) => envelope),
  });

  return Object.freeze({
    stepService: service,
    recoveryService: service,
    metadataQueueDrainer: service,
    maintenanceService,
    cacheInvalidationService: service,
  });
}

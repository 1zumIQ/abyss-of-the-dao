import 'server-only';

import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server/publisher';
import {
  readWorkshopDymodSigningConfiguration,
  type DymodSigningKeyring,
} from '@/modules/dymod/server/signing-config';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';
import type {
  WorkshopRegistryPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import type {
  WorkshopPublicationPersistence,
} from '@/modules/publication/server/persistence';
import {
  createWorkshopBlobPlatform,
  createWorkshopRegistryCurrentPointerStore,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';
import {
  resolveWorkshopRuntimeDatabaseConfig,
} from '@/platform/database/server/runtime-config';
import { withWorkshopDb } from '@/platform/database/server/client';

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
import type { WorkshopRegistryPublicationBusinessPort } from './publication-context';
import { createWorkshopRegistryPublicationService } from './service';

export type WorkshopRegistryPublicationRuntime = Readonly<{
  stepService: WorkshopRegistryPublicationWorkflowStepService;
  metadataQueueDrainer: WorkshopRegistryMetadataQueueDrainer;
  maintenanceService: WorkshopRegistryMaintenanceService;
}>;

export type WorkshopRegistryPublicationCompositionPort = Readonly<{
  environment: 'preview' | 'production';
  trustDomain: 'preview' | 'production';
  publicOrigin: string;
  publicationPersistence: WorkshopPublicationPersistence<
    WorkshopDatabaseTransaction
  >;
  publicationBusiness: WorkshopRegistryPublicationBusinessPort;
  assertSigningKeyIsolation(
    signingKeys: DymodSigningKeyring,
    environment: Readonly<Record<string, string | undefined>>,
  ): void;
}>;

export function createWorkshopRegistryPublicationRuntime(
  publication: WorkshopRegistryPublicationCompositionPort,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopRegistryPublicationRuntime {
  const database = resolveWorkshopRuntimeDatabaseConfig(environment);
  const blob = resolveWorkshopBlobProviderConfig(environment);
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

  publication.assertSigningKeyIsolation(signing.signingKeys, environment);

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
    metadataQueueDrainer: service,
    maintenanceService,
  });
}

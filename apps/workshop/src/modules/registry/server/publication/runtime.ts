import 'server-only';

import {
  readWorkshopDymodSigningConfiguration,
} from '@/modules/dymod/server';
import {
  type WorkshopDatabaseTransaction,
} from '@/modules/identity/server';
import type {
  WorkshopRegistryPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import {
  createDrizzleWorkshopPublicationPersistence,
  assertWorkshopPublicationSigningKeyIsolation,
  resolveWorkshopPublicationRuntimeConfiguration,
} from '@/modules/publication/server';
import {
  createVercelBlobPlatform,
  createVercelRegistryCurrentPointerStore,
  resolveWorkshopRuntimeBlobConfig,
} from '@/platform/blob/server';
import {
  resolveWorkshopRuntimeDatabaseConfig,
  withWorkshopDb,
} from '@/platform/database/server';

import { loadPublishedWorkshopRegistryCardCatalog } from '../card-catalog';
import { createDrizzleRegistryPublicationPersistence } from './drizzle-persistence';
import {
  createWorkshopRegistryPublicationService,
  type WorkshopRegistryMetadataQueueDrainer,
} from './service';

export type WorkshopRegistryPublicationRuntime = Readonly<{
  stepService: WorkshopRegistryPublicationWorkflowStepService;
  metadataQueueDrainer: WorkshopRegistryMetadataQueueDrainer;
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
    loadCardManifests: async () => (
      await loadPublishedWorkshopRegistryCardCatalog()
    ).map(({ manifest }) => manifest),
  });

  return Object.freeze({
    stepService: service,
    metadataQueueDrainer: service,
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

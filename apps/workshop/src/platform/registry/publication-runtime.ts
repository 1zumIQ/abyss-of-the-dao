import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { deferWorkshopCleanupOutbox } from '@/platform/cleanup/publisher';
import type { WorkshopDymodSigningConfiguration } from '@daoyuan/domain/dymod/signing';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type {
  WorkshopPublicationPersistence,
} from '@daoyuan/publication/server/persistence';
import {
  createWorkshopBlobPlatform,
  createWorkshopRegistryCurrentPointerStore,
} from '#workshop/provider/blob';
import type { resolveWorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';
import { withWorkshopDb } from '@/platform/database';

import {
  loadPublishedWorkshopRegistryCardCatalog,
  loadPublishedWorkshopRegistryReviewedCardCatalog,
} from '@daoyuan/registry/server/card-catalog';
import { createDrizzleRegistryPublicationPersistence } from '@daoyuan/registry/server/publication/drizzle-persistence';
import type { WorkshopRegistryQueueWriter } from '@daoyuan/registry/server/publication/metadata-queue';
import {
  createWorkshopRegistryMaintenanceService,
  type WorkshopRegistryMaintenanceService,
} from '@daoyuan/registry/server/publication/maintenance';
import type { WorkshopRegistryPublicationBusinessPort } from '@daoyuan/registry/server/publication/publication-context';
import { createWorkshopRegistryPublicationService } from '@daoyuan/registry/server/publication/service';
import type { WorkshopRegistryConsumerCacheInvalidationService } from '@daoyuan/registry/server/publication/consumer-cache-invalidation';

export type WorkshopRegistryPublicationRuntime = Readonly<{
  stepService: Pick<ReturnType<typeof createWorkshopRegistryPublicationService>,
    'prepareRegistryPublication' | 'classifyFailure'>;
  queueWriter: WorkshopRegistryQueueWriter;
  maintenanceService: WorkshopRegistryMaintenanceService;
  cacheInvalidationService: WorkshopRegistryConsumerCacheInvalidationService;
}>;

/**
 * Publication resolves and cross-checks these runtime components before it
 * composes Registry publication.
 */
type WorkshopRegistryPublicationCompositionPort = Readonly<{
  publicOrigin: string;
  blob: ReturnType<typeof resolveWorkshopR2RuntimeConfig>;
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
  const loadCardManifests = () => runPromise(portStep(() => loadPublishedWorkshopRegistryCardCatalog()).pipe(
    Effect.map((catalog) => catalog.map(({ published }) => published.data)),
  ));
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
    loadCardManifests: () => runPromise(portStep(() => loadPublishedWorkshopRegistryReviewedCardCatalog()).pipe(
      Effect.map((catalog) => catalog.map(({ published }) => published)),
    )),
  });

  return Object.freeze({
    stepService: Object.freeze({
      prepareRegistryPublication: service.prepareRegistryPublication,
      classifyFailure: service.classifyFailure,
    }),
    queueWriter: service,
    maintenanceService,
    cacheInvalidationService: service,
  });
}

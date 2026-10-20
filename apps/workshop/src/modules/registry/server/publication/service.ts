import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import type {
  DymodSigningKeyring,
  DymodTrustedPublicKeyRegistry,
} from '@/modules/dymod/server';
import type {
  WorkshopRegistryPublicationWorkflowStepService,
} from '@/modules/publication/domain';
import type {
  WorkshopPublicationPersistence,
  WorkshopPublicationTransactionRunner,
} from '@/modules/publication/server/persistence';
import { registryContentBaseUrlSchema } from '@/modules/registry/domain';
import type {
  WorkshopBlobPlatformPort,
  WorkshopRegistryCurrentPointerStorePort,
} from '@/platform/blob';

import type { WorkshopRegistryMaintenancePublicationPort } from './maintenance';
import { createRegistryMetadataPublicationSteps } from './metadata-steps';
import type { RegistryPublicationPersistence } from './persistence';
import type {
  RegistryPublicationCardManifestLoader,
  RegistryPublicationContext,
  WorkshopRegistryPublicationBusinessPort,
} from './publication-context';
import { createReleasePublicationProjector } from './release-projection';
import { createRegistryReleasePublicationSteps } from './release-steps';
import {
  classifyRegistryPublicationFailure,
  serviceError,
} from './service-failure';
import { createRegistrySnapshotWriter } from './snapshot-writer';
import { createVerifiedRegistryReader } from './verified-current';

export type WorkshopRegistryPublicationService =
  & WorkshopRegistryPublicationWorkflowStepService
  & WorkshopRegistryMaintenancePublicationPort;

export type CreateWorkshopRegistryPublicationServiceOptions<Transaction> = Readonly<{
  registryPersistence: RegistryPublicationPersistence<Transaction>;
  publicationPersistence: WorkshopPublicationPersistence<Transaction>;
  runTransaction: WorkshopPublicationTransactionRunner<Transaction>;
  blobPlatform: WorkshopBlobPlatformPort;
  currentPointerStore: WorkshopRegistryCurrentPointerStorePort;
  signingKeys: DymodSigningKeyring;
  trustedPublicKeys: DymodTrustedPublicKeyRegistry;
  contentBaseUrl: string;
  loadCardManifests: RegistryPublicationCardManifestLoader;
  publicationBusiness: WorkshopRegistryPublicationBusinessPort;
  deferCleanupOutbox?: (outboxId: string) => void;
  generateId?: () => string;
  now?: () => string;
}>;

export function createWorkshopRegistryPublicationService<Transaction>(
  options: CreateWorkshopRegistryPublicationServiceOptions<Transaction>,
): WorkshopRegistryPublicationService {
  if (
    options.blobPlatform.environment !== options.signingKeys.trustDomain
    || options.trustedPublicKeys.trustDomain !== options.signingKeys.trustDomain
  ) {
    throw serviceError(
      'REGISTRY_RUNTIME_ENVIRONMENT_INVALID',
      'configuration',
      false,
      'Registry runtime environment isolation is invalid',
    );
  }
  const context: RegistryPublicationContext<Transaction> = Object.freeze({
    registryPersistence: options.registryPersistence,
    publicationPersistence: options.publicationPersistence,
    runTransaction: options.runTransaction,
    blobPlatform: options.blobPlatform,
    currentPointerStore: options.currentPointerStore,
    signingKeys: options.signingKeys,
    trustedPublicKeys: options.trustedPublicKeys,
    loadCardManifests: options.loadCardManifests,
    publicationBusiness: options.publicationBusiness,
    deferCleanupOutbox: options.deferCleanupOutbox,
    generateId: options.generateId ?? uuidV7,
    now: options.now ?? (() => new Date().toISOString()),
    contentBaseUrl: registryContentBaseUrlSchema.parse(options.contentBaseUrl),
  });
  const reader = createVerifiedRegistryReader(context);
  const writer = createRegistrySnapshotWriter(context, reader);
  const release = createRegistryReleasePublicationSteps(
    context,
    reader,
    createReleasePublicationProjector(context),
    writer,
  );
  const metadata = createRegistryMetadataPublicationSteps(context, reader, writer);

  return Object.freeze({
    prepareRegistryPublication: release.prepareRegistryPublication,
    sealRegistrySnapshot: release.sealRegistrySnapshot,
    commitRegistrySnapshot: release.commitRegistrySnapshot,
    publishRegistrySnapshot: release.publishRegistrySnapshot,
    drainNextMetadataRequest: metadata.drainNextMetadataRequest,
    publishPreparedSnapshotRenewal: metadata.publishPreparedSnapshotRenewal,
    readMaintenanceBase: metadata.readMaintenanceBase,
    prepareMaintenanceRequest: metadata.prepareMaintenanceRequest,
    classifyFailure: (_phase: unknown, error: unknown) => classifyRegistryPublicationFailure(
      options.publicationBusiness,
      error,
    ),
    recordExecutionFailure: release.recordExecutionFailure,
  });
}

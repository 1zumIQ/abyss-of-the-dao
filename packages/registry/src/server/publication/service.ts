import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import type {
  WorkshopRegistryPublicationRecoveryService,
  WorkshopRegistryPublicationWorkflowStepService,
} from '@daoyuan/publication/domain';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/snapshot';

import {
  createRegistryConsumerCacheInvalidationService,
  type WorkshopRegistryConsumerCacheInvalidationService,
} from './consumer-cache-invalidation';

import type { WorkshopRegistryMaintenancePublicationPort } from './maintenance';
import { createRegistryMetadataPublicationSteps } from './metadata-steps';
import type { RegistryPublicationContext } from './publication-context';
import { createReleasePublicationProjector } from './release-projection';
import { createRegistryReleasePublicationSteps } from './release-steps';
import {
  classifyRegistryPublicationFailure,
  serviceError,
} from './service-failure';
import { createRegistrySnapshotWriter } from './snapshot-writer';
import { createVerifiedRegistryReader } from './verified-current';

type WorkshopRegistryPublicationService =
  & WorkshopRegistryPublicationWorkflowStepService
  & WorkshopRegistryPublicationRecoveryService
  & WorkshopRegistryMaintenancePublicationPort
  & WorkshopRegistryConsumerCacheInvalidationService;

type ServiceOptions<Transaction> =
  & Omit<RegistryPublicationContext<Transaction>, 'deferCleanupOutbox' | 'generateId' | 'now'>
  & Partial<Pick<RegistryPublicationContext<Transaction>, 'deferCleanupOutbox' | 'generateId' | 'now'>>;

export function createWorkshopRegistryPublicationService<Transaction>(
  options: ServiceOptions<Transaction>,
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
    ...options,
    // The context key is required even when no outbox deferral is supplied.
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
  const cacheInvalidation = createRegistryConsumerCacheInvalidationService({
    environment: context.blobPlatform.environment,
    trustDomain: context.signingKeys.trustDomain,
    registryPersistence: context.registryPersistence,
    runTransaction: context.runTransaction,
    readCurrentIndex: async () => {
      const current = await reader.readVerifiedCurrentOrEmpty();
      return current.kind === 'current' ? current.verifiedIndex.current : null;
    },
  });

  return Object.freeze({
    prepareRegistryPublication: release.prepareRegistryPublication,
    sealRegistrySnapshot: release.sealRegistrySnapshot,
    commitRegistrySnapshot: release.commitRegistrySnapshot,
    drainNextMetadataRequest: metadata.drainNextMetadataRequest,
    publishPreparedSnapshotRenewal: metadata.publishPreparedSnapshotRenewal,
    readMaintenanceBase: metadata.readMaintenanceBase,
    prepareMaintenanceRequest: metadata.prepareMaintenanceRequest,
    classifyFailure: (_phase: unknown, error: unknown) => classifyRegistryPublicationFailure(
      options.publicationBusiness,
      error,
    ),
    recordExecutionFailure: release.recordExecutionFailure,
    settleExhaustedReleaseExecution: release.settleExhaustedReleaseExecution,
    resolveConsumerCacheInvalidation: cacheInvalidation.resolveConsumerCacheInvalidation,
  });
}

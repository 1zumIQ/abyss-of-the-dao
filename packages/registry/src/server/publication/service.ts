import 'server-only';

import { v7 as uuidV7 } from 'uuid';

import type { PublicationExecutionFenceV1 } from '@daoyuan/publication/domain/attempt';
import type { RegistryQueueWriteResult, WorkshopRegistryQueueWriter } from './metadata-queue';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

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
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

type WorkshopRegistryPublicationService =
  & WorkshopRegistryQueueWriter
  & Readonly<{
    prepareRegistryPublication(input: Readonly<{ fence: PublicationExecutionFenceV1 }>): Promise<Readonly<{ registryRequestId: string }>>;
    classifyFailure(phase: unknown, error: unknown): ReturnType<typeof classifyRegistryPublicationFailure>;
  }>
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
    createReleasePublicationProjector(context),
    writer,
  );
  const metadata = createRegistryMetadataPublicationSteps(context, reader, writer);
  const cacheInvalidation = createRegistryConsumerCacheInvalidationService({
    environment: context.blobPlatform.environment,
    trustDomain: context.signingKeys.trustDomain,
    registryPersistence: context.registryPersistence,
    runTransaction: context.runTransaction,
  });

  const { registryPersistence, runTransaction, blobPlatform } = context;
  const { environment } = blobPlatform;

  const publishRequest = Effect.fn('registry.publication.publish-request')(function* (requestId: string): Effect.fn.Return<RegistryQueueWriteResult, unknown> {
    const request = yield* awaitPort(runTransaction(transaction => runPromise(Effect.gen(function* () {
      const observed = yield* awaitPort(registryPersistence.readRequest(transaction, requestId));
      if (observed === null) return null;
      if (observed.environment !== environment || observed.trustDomain !== context.signingKeys.trustDomain) {
        throw serviceError('REGISTRY_REQUEST_ENVIRONMENT_INVALID', 'source_integrity', false,
          'Registry request does not belong to this environment');
      }
      if (observed.status === 'failed') return null;
      if (observed.status !== 'succeeded') return yield* awaitPort(registryPersistence.startRequest(transaction, requestId));
      if (observed.kind === 'snapshot_renewal') return null;
      const snapshot = yield* awaitPort(registryPersistence.readSnapshotByRequest(transaction, requestId));
      return snapshot?.status === 'published' ? { refreshRequestId: requestId } : null;
    }))));
    if (request === null) return { status: 'unchanged' };
    if ('refreshRequestId' in request) {
      return { status: 'unchanged', refreshRequestId: request.refreshRequestId };
    }
    return yield* (request.kind === 'release_published'
      ? release.publishReleaseRequest(request)
      : metadata.publishMetadataRequest(request));
  });

  const recoverReadySnapshot = Effect.fn('registry.publication.recover-ready-snapshot')(function* (): Effect.fn.Return<
    RegistryQueueWriteResult,
    unknown
  > {
    const requestId = yield* awaitPort(runTransaction(transaction => (
      registryPersistence.readReadySnapshotRequestId(transaction, environment)
    )));
    return requestId === null ? { status: 'unchanged' } : yield* publishRequest(requestId);
  });

  return Object.freeze({
    prepareRegistryPublication: promiseFunction(release.prepareRegistryPublication),
    publishRequest: promiseFunction(publishRequest),
    recoverReadySnapshot: promiseFunction(recoverReadySnapshot),
    readPendingRequestIds: (afterRequestId?: string) => runTransaction(transaction => (
      registryPersistence.readPendingRequestIds(transaction, environment, afterRequestId)
    )),
    readMaintenanceBase: promiseFunction(metadata.readMaintenanceBase),
    prepareMaintenanceRequest: promiseFunction(metadata.prepareMaintenanceRequest),
    classifyFailure: (_phase: unknown, error: unknown) => classifyRegistryPublicationFailure(
      options.publicationBusiness,
      error,
    ),
    resolveConsumerCacheInvalidation: cacheInvalidation.resolveConsumerCacheInvalidation,
  });
}

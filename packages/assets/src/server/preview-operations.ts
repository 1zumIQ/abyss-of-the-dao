import 'server-only';

import { createHash } from 'node:crypto';

import * as Effect from 'effect/Effect';

import {
  WorkshopImageError,
  type GetDraftAssetPreviewCommandV1,
  type GetPrivateImagePreviewCommandV1,
  type NormalizedPrivateImageMetadataV1,
} from '@daoyuan/domain/assets';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import {
  readWorkshopBlobWithinLimit,
  sameWorkshopBlobEtag,
  type ServerOwnedBlobPathname,
  type WorkshopBlobOperationOptions,
  type WorkshopBlobReadPlatformPort,
  type WorkshopBlobReadStorePort,
} from '@daoyuan/blob/workshop';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import { imagePersistenceStep } from './operation-primitives';
import type {
  DraftAssetPreviewDescriptor,
  PrivateImagePreviewDescriptor,
  WorkshopImagePreviewPersistence,
} from './persistence';

type WorkshopImagePreviewRead = Readonly<{
  stream: ReadableStream<Uint8Array>;
  metadata: Readonly<{ size: number; etag: string }>;
}>;

/** Persistence decoded the image identity with the Domain image schema. */
type ImagePreviewDescriptor = Readonly<{
  pathname: ServerOwnedBlobPathname;
  blobId: string;
  sha256: string;
  mimeType: NormalizedPrivateImageMetadataV1['mimeType'];
  byteLength: number;
  etag: string;
}>;

type ImagePreviewFailureCode = 'PRIVATE_IMAGE_NOT_AVAILABLE' | 'ASSET_NOT_FOUND';

export type WorkshopImagePreviewOperations = Readonly<{
  getPrivatePreview: (
    request: Request,
    command: GetPrivateImagePreviewCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopImagePreviewRead>;
  getDraftAssetPreview: (
    request: Request,
    command: GetDraftAssetPreviewCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopImagePreviewRead>;
}>;

type CreateWorkshopImagePreviewOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopImagePreviewPersistence<Transaction>;
  requestIdentity: WorkshopReadOnlyRequestIdentity<Transaction>;
  blobPlatform: WorkshopBlobReadPlatformPort;
}>;

function streamVerifiedImageBytes(bytes: Uint8Array): ReadableStream<Uint8Array> {
  const chunkSize = 64 * 1024;
  let offset = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      const nextOffset = Math.min(offset + chunkSize, bytes.byteLength);
      controller.enqueue(bytes.subarray(offset, nextOffset));
      offset = nextOffset;
    },
  }, { highWaterMark: 0 });
}

const openVerifiedImagePreview = Effect.fn('assets.open-verified-image-preview')(function* (
  store: WorkshopBlobReadStorePort,
  descriptor: ImagePreviewDescriptor,
  failureCode: ImagePreviewFailureCode,
  operationOptions?: WorkshopBlobOperationOptions,
) {
  const unavailableMessage = failureCode === 'ASSET_NOT_FOUND'
    ? 'The requested Workshop asset is not available'
    : 'The requested private image is not available';
  const unavailable = () => new WorkshopImageError(failureCode, unavailableMessage);
  const image = yield* portStep(() => store.get(descriptor.pathname, operationOptions));
  if (!image) return yield* Effect.fail(unavailable());
  if (
    image.metadata.pathname !== descriptor.pathname
    || image.metadata.contentType !== descriptor.mimeType
    || image.metadata.size !== descriptor.byteLength
    || !sameWorkshopBlobEtag(image.metadata.etag, descriptor.etag)
  ) {
    yield* portStep(() => image.stream.cancel());
    return yield* Effect.fail(unavailable());
  }

  const bytes = yield* portStep(() => readWorkshopBlobWithinLimit(image, descriptor.byteLength));
  if (createHash('sha256').update(bytes).digest('hex') !== descriptor.sha256) {
    return yield* Effect.fail(unavailable());
  }
  return Object.freeze({
    stream: streamVerifiedImageBytes(bytes),
    metadata: Object.freeze({ size: descriptor.byteLength, etag: descriptor.etag }),
  }) satisfies WorkshopImagePreviewRead;
});

export function createWorkshopImagePreviewOperations<Transaction>(
  options: CreateWorkshopImagePreviewOperationsOptions<Transaction>,
): WorkshopImagePreviewOperations {
  const { persistence, requestIdentity, blobPlatform } = options;

  function readDescriptor<Descriptor extends ImagePreviewDescriptor>(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    read: (actor: WorkshopActor, transaction: Transaction) => Effect.Effect<Descriptor, unknown>,
    missingCode: 'PRIVATE_IMAGE_NOT_FOUND' | 'ASSET_NOT_FOUND',
  ): Effect.Effect<Descriptor, unknown> {
    return Effect.flatMap(
      // The read-only identity lends its transaction to a Promise callback.
      portStep(() => requestIdentity.withReadOnlyActor(request, promiseFunction(read), environment)),
      (outcome) => outcome
        ? Effect.succeed(outcome.result)
        : Effect.fail(new WorkshopImageError(
            missingCode,
            missingCode === 'ASSET_NOT_FOUND'
              ? 'The requested Workshop asset does not exist'
              : 'The requested Workshop private image does not exist',
          )),
    );
  }

  const getPrivatePreview = Effect.fn('assets.get-private-image-preview')(function* (
    request: Request,
    command: GetPrivateImagePreviewCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) {
    const descriptor = yield* readDescriptor<PrivateImagePreviewDescriptor>(
      request,
      environment,
      (actor, transaction) => imagePersistenceStep(() => persistence.getPreviewDescriptor(transaction, {
        actor,
        environment: blobPlatform.environment,
        privateObjectId: command.data.privateObjectId,
      })),
      'PRIVATE_IMAGE_NOT_FOUND',
    );
    return yield* openVerifiedImagePreview(
      blobPlatform.privateStore,
      descriptor,
      'PRIVATE_IMAGE_NOT_AVAILABLE',
      { signal: request.signal },
    );
  });

  const getDraftAssetPreview = Effect.fn('assets.get-draft-asset-preview')(function* (
    request: Request,
    command: GetDraftAssetPreviewCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) {
    const descriptor = yield* readDescriptor<DraftAssetPreviewDescriptor>(
      request,
      environment,
      (actor, transaction) => imagePersistenceStep(() => persistence.getDraftAssetPreviewDescriptor(transaction, {
        actor,
        environment: blobPlatform.environment,
        draftId: command.data.draftId,
        assetId: command.data.assetId,
      })),
      'ASSET_NOT_FOUND',
    );
    // The URL names one image; other bytes must never be cached under it.
    if (descriptor.sha256 !== command.data.contentVersion) {
      return yield* Effect.fail(new WorkshopImageError('ASSET_NOT_FOUND', 'The requested Workshop asset is not available'));
    }
    const store = descriptor.store === 'private'
      ? blobPlatform.privateStore
      : blobPlatform.publicStore;
    return yield* openVerifiedImagePreview(
      store,
      descriptor,
      'ASSET_NOT_FOUND',
      { signal: request.signal },
    );
  });

  return Object.freeze({
    getPrivatePreview: promiseFunction(getPrivatePreview),
    getDraftAssetPreview: promiseFunction(getDraftAssetPreview),
  });
}

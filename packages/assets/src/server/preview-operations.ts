import 'server-only';

import { createHash } from 'node:crypto';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
  WorkshopImageError,
  getDraftAssetPreviewCommandSchemaV1,
  getPrivateImagePreviewCommandSchemaV1,
} from '@daoyuan/domain/assets';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  readWorkshopBlobWithinLimit,
  sameWorkshopBlobEtag,
  type ServerOwnedBlobPathname,
  type WorkshopBlobOperationOptions,
  type WorkshopBlobReadPlatformPort,
  type WorkshopBlobReadStorePort,
} from '@daoyuan/blob/workshop';

import { unwrapImagePersistenceResult } from './operation-primitives';
import type {
  DraftAssetPreviewDescriptor,
  PrivateImagePreviewDescriptor,
  WorkshopImagePreviewPersistence,
} from './persistence';

type WorkshopImagePreviewRead = Readonly<{
  stream: ReadableStream<Uint8Array>;
  metadata: Readonly<{ size: number; etag: string }>;
}>;

type ImagePreviewDescriptor = Readonly<{
  pathname: ServerOwnedBlobPathname;
  blobId: string;
  sha256: string;
  mimeType: 'image/webp';
  byteLength: number;
  etag: string;
}>;

type ImagePreviewFailureCode = 'PRIVATE_IMAGE_NOT_AVAILABLE' | 'ASSET_NOT_FOUND';

export type WorkshopImagePreviewOperations = Readonly<{
  getPrivatePreview: (
    request: Request,
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<WorkshopImagePreviewRead>;
  getDraftAssetPreview: (
    request: Request,
    command: unknown,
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

async function openVerifiedImagePreview(
  store: WorkshopBlobReadStorePort,
  descriptor: ImagePreviewDescriptor,
  failureCode: ImagePreviewFailureCode,
  operationOptions?: WorkshopBlobOperationOptions,
): Promise<WorkshopImagePreviewRead> {
  const unavailableMessage = failureCode === 'ASSET_NOT_FOUND'
    ? 'The requested Workshop asset is not available'
    : 'The requested private image is not available';
  const unavailable = () => new WorkshopImageError(failureCode, unavailableMessage);
  if (
    descriptor.mimeType !== WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE
    || !/^[0-9a-f]{64}$/u.test(descriptor.sha256)
    || descriptor.blobId !== `sha256:${descriptor.sha256}`
    || !Number.isSafeInteger(descriptor.byteLength)
    || descriptor.byteLength <= 0
    || descriptor.byteLength > WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES
  ) throw unavailable();

  const image = await store.get(descriptor.pathname, operationOptions);
  if (!image) throw unavailable();
  if (
    image.metadata.pathname !== descriptor.pathname
    || image.metadata.contentType !== descriptor.mimeType
    || image.metadata.size !== descriptor.byteLength
    || !sameWorkshopBlobEtag(image.metadata.etag, descriptor.etag)
  ) {
    await image.stream.cancel();
    throw unavailable();
  }

  const bytes = await readWorkshopBlobWithinLimit(image, descriptor.byteLength);
  if (createHash('sha256').update(bytes).digest('hex') !== descriptor.sha256) {
    throw unavailable();
  }
  return Object.freeze({
    stream: streamVerifiedImageBytes(bytes),
    metadata: Object.freeze({ size: descriptor.byteLength, etag: descriptor.etag }),
  });
}

export function createWorkshopImagePreviewOperations<Transaction>(
  options: CreateWorkshopImagePreviewOperationsOptions<Transaction>,
): WorkshopImagePreviewOperations {
  const { persistence, requestIdentity, blobPlatform } = options;

  async function readDescriptor<Descriptor extends ImagePreviewDescriptor>(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    read: (actor: WorkshopActor, transaction: Transaction) => Promise<Descriptor>,
    missingCode: 'PRIVATE_IMAGE_NOT_FOUND' | 'ASSET_NOT_FOUND',
  ): Promise<Descriptor> {
    const outcome = await requestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => read(actor, transaction),
      environment,
    );
    if (!outcome) {
      throw new WorkshopImageError(
        missingCode,
        missingCode === 'ASSET_NOT_FOUND'
          ? 'The requested Workshop asset does not exist'
          : 'The requested Workshop private image does not exist',
      );
    }
    return outcome.result;
  }

  return Object.freeze({
    async getPrivatePreview(request, rawCommand, environment) {
      const command = getPrivateImagePreviewCommandSchemaV1.parse(rawCommand);
      const descriptor = await readDescriptor<PrivateImagePreviewDescriptor>(
        request,
        environment,
        async (actor, transaction) => unwrapImagePersistenceResult(
          await persistence.getPreviewDescriptor(transaction, {
            actor,
            environment: blobPlatform.environment,
            privateObjectId: command.data.privateObjectId,
          }),
        ),
        'PRIVATE_IMAGE_NOT_FOUND',
      );
      return openVerifiedImagePreview(
        blobPlatform.privateStore,
        descriptor,
        'PRIVATE_IMAGE_NOT_AVAILABLE',
        { signal: request.signal },
      );
    },

    async getDraftAssetPreview(request, rawCommand, environment) {
      const command = getDraftAssetPreviewCommandSchemaV1.parse(rawCommand);
      const descriptor = await readDescriptor<DraftAssetPreviewDescriptor>(
        request,
        environment,
        async (actor, transaction) => unwrapImagePersistenceResult(
          await persistence.getDraftAssetPreviewDescriptor(transaction, {
            actor,
            environment: blobPlatform.environment,
            draftId: command.data.draftId,
            assetId: command.data.assetId,
          }),
        ),
        'ASSET_NOT_FOUND',
      );
      // The URL names one image; other bytes must never be cached under it.
      if (descriptor.sha256 !== command.data.contentVersion) {
        throw new WorkshopImageError('ASSET_NOT_FOUND', 'The requested Workshop asset is not available');
      }
      const store = descriptor.store === 'private'
        ? blobPlatform.privateStore
        : blobPlatform.publicStore;
      return openVerifiedImagePreview(
        store,
        descriptor,
        'ASSET_NOT_FOUND',
        { signal: request.signal },
      );
    },
  });
}

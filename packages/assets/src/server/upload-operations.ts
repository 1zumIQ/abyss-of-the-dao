import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import * as Effect from 'effect/Effect';

import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
  begunImageUploadSchemaV1,
  type BeginImageUploadCommandV1,
  type BegunImageUploadV1,
} from '@daoyuan/domain/assets';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
} from '@daoyuan/domain/normalized-image';
import { v7 as uuidV7 } from 'uuid';

import { promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  deferCommittedCleanupOutbox,
  imagePersistenceStep,
  runCommittedImageMutation,
  type AssetRequestOptions,
} from './operation-primitives';
import type {
  PersistedUploadIntent,
  PersistedUploadReservation,
  WorkshopImageUploadPersistence,
} from './persistence';

export type WorkshopImageUploadOperations = Readonly<{
  beginUpload: (
    request: Request,
    command: BeginImageUploadCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<BegunImageUploadV1>;
}>;

type CreateWorkshopImageUploadOperationsOptions<Transaction> = AssetRequestOptions<Transaction> & Readonly<{
  persistence: WorkshopImageUploadPersistence<Transaction>;
  environment: PackageReleaseEnvironment;
}>;

function projectBegunUpload(intent: PersistedUploadIntent): BegunImageUploadV1 {
  return begunImageUploadSchemaV1.parse({
    schemaVersion: 1,
    data: {
      uploadIntentId: intent.uploadIntentId,
      status: 'reserved',
      uploadDeadlineAt: intent.uploadDeadlineAt.toISOString(),
      maximumSizeInBytes: WORKSHOP_RAW_IMAGE_MAX_BYTES,
      allowedMediaTypes: WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
    },
  });
}

export function createWorkshopImageUploadOperations<Transaction>(
  options: CreateWorkshopImageUploadOperationsOptions<Transaction>,
): WorkshopImageUploadOperations {
  const {
    persistence,
    requestIdentity,
    environment: deploymentEnvironment,
    deferCleanupOutbox,
    generateId = uuidV7,
    now = () => new Date(),
  } = options;

  const beginUpload = Effect.fn('assets.begin-image-upload')(function* (
    request: Request,
    command: BeginImageUploadCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) {
    const createdAt = now();
    const prepared = Object.freeze({
      environment: deploymentEnvironment,
      draftId: command.draftId,
      clientRequestId: command.clientRequestId,
      declaredByteLength: command.declaredByteLength,
      declaredMediaType: command.declaredMediaType,
      uploadIntentId: generateId(),
      privateObjectId: generateId(),
      // The quota covers stored bytes: the source is read into memory and
      // never stored, so only the normalized output is reserved.
      reservedBytes: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
      createdAt,
      uploadDeadlineAt: new Date(
        createdAt.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
      ),
      expiryOutboxId: generateId(),
    });
    const persisted: PersistedUploadReservation = yield* runCommittedImageMutation(
      requestIdentity,
      request,
      environment,
      (actor, transaction) => imagePersistenceStep(() => persistence.beginUpload(transaction, {
        ...prepared,
        actor,
      })),
    );
    deferCommittedCleanupOutbox(persisted.expiryOutboxId, deferCleanupOutbox);
    return projectBegunUpload(persisted.intent);
  });

  return Object.freeze({ beginUpload: promiseFunction(beginUpload) });
}

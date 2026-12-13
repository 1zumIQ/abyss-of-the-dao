import 'server-only';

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
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { v7 as uuidV7 } from 'uuid';

import { promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  deferCommittedCleanupOutbox,
  imagePersistenceStep,
  runCommittedImageMutation,
  type WorkshopCleanupOutboxDeferrer,
  type WorkshopImageClock,
  type WorkshopImageIdGenerator,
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

type CreateWorkshopImageUploadOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopImageUploadPersistence<Transaction>;
  requestIdentity: WorkshopRequestIdentity<Transaction>;
  environment: 'preview' | 'production';
  deferCleanupOutbox?: WorkshopCleanupOutboxDeferrer;
  generateId?: WorkshopImageIdGenerator;
  now?: WorkshopImageClock;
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
      draftId: command.data.draftId,
      clientRequestId: command.data.clientRequestId,
      declaredByteLength: command.data.declaredByteLength,
      declaredMediaType: command.data.declaredMediaType,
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

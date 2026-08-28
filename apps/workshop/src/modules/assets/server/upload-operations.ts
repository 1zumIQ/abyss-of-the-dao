import 'server-only';

import {
  WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_RAW_IMAGE_MAX_BYTES,
  WORKSHOP_SOURCE_IMAGE_MEDIA_TYPES,
  beginImageUploadCommandCodec,
  begunImageUploadSchemaV1,
  type BegunImageUploadV1,
} from '@/modules/assets/domain';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import { v7 as uuidV7 } from 'uuid';

import {
  deferCommittedCleanupOutbox,
  unwrapImagePersistenceResult,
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
    command: unknown,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<BegunImageUploadV1>;
}>;

export type CreateWorkshopImageUploadOperationsOptions<Transaction> = Readonly<{
  persistence: WorkshopImageUploadPersistence<Transaction>;
  requestIdentity: WorkshopRequestIdentity<Transaction>;
  environment: 'preview' | 'production';
  deferCleanupOutbox?: WorkshopCleanupOutboxDeferrer;
  generateId?: WorkshopImageIdGenerator;
  now?: WorkshopImageClock;
}>;

function normalizationPeakReservationBytes(declaredByteLength: number): number {
  return declaredByteLength + WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
}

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

  async function withMutation<Result>(
    request: Request,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    mutation: (actor: WorkshopActor, transaction: Transaction) => Promise<Result>,
  ): Promise<Result> {
    const outcome = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await mutation(actor, transaction),
      ),
      environment,
    );
    return outcome.result;
  }

  return Object.freeze({
    async beginUpload(request, rawCommand, environment) {
      const command = beginImageUploadCommandCodec.decode(rawCommand);
      const createdAt = now();
      const prepared = Object.freeze({
        environment: deploymentEnvironment,
        draftId: command.data.draftId,
        clientRequestId: command.data.clientRequestId,
        declaredByteLength: command.data.declaredByteLength,
        declaredMediaType: command.data.declaredMediaType,
        uploadIntentId: generateId(),
        privateObjectId: generateId(),
        reservedBytes: normalizationPeakReservationBytes(command.data.declaredByteLength),
        createdAt,
        uploadDeadlineAt: new Date(
          createdAt.getTime() + WORKSHOP_IMAGE_UPLOAD_DEADLINE_MS,
        ),
        expiryOutboxId: generateId(),
      });
      const persisted: PersistedUploadReservation = await withMutation(
        request,
        environment,
        async (actor, transaction) => {
          requireWorkshopCapability(actor, 'edit_owned_mod');
          return unwrapImagePersistenceResult(await persistence.beginUpload(transaction, {
            ...prepared,
            actor,
          }));
        },
      );
      deferCommittedCleanupOutbox(persisted.expiryOutboxId, deferCleanupOutbox);
      return projectBegunUpload(persisted.intent);
    },
  });
}

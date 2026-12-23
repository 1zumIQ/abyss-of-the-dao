import 'server-only';

import type { PackageReleaseEnvironment } from '@daoyuan/domain/mod-content/release-identity';
import { createHash } from 'node:crypto';

import * as Effect from 'effect/Effect';

import { workshopAssetId } from '@daoyuan/content/workshop-identity';
import {
  attachedNormalizedImageSchemaV1,
  cancelledImageUploadSchemaV1,
  type AttachNormalizedImageCommandV1,
  type AttachedNormalizedImageV1,
  type CancelImageUploadCommandV1,
  type CancelledImageUploadV1,
} from '@daoyuan/domain/assets';
import { assetIdSchema, type AssetId } from '@daoyuan/domain/mod-content/primitives';
import { v7 as uuidV7 } from 'uuid';

import { promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  deferCommittedCleanupOutbox,
  imagePersistenceStep,
  runCommittedImageMutation,
  type AssetRequestOptions,
  type WorkshopImageIdGenerator,
} from './operation-primitives';
import type { WorkshopImageAttachmentPersistence } from './persistence';

export type WorkshopImageAttachmentOperations = Readonly<{
  cancelUpload: (
    request: Request,
    command: CancelImageUploadCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<CancelledImageUploadV1>;
  attachImage: (
    request: Request,
    command: AttachNormalizedImageCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<AttachedNormalizedImageV1>;
}>;

type CreateWorkshopImageAttachmentOperationsOptions<Transaction> = AssetRequestOptions<Transaction> & Readonly<{
  persistence: WorkshopImageAttachmentPersistence<Transaction>;
  environment: PackageReleaseEnvironment;
}>;

function asAssetId(generateId: WorkshopImageIdGenerator): AssetId {
  return assetIdSchema.parse(workshopAssetId(generateId()));
}

function attachMutationFingerprint(
  input: AttachNormalizedImageCommandV1,
): string {
  const operation = input.operation.kind === 'create'
    ? {
        kind: input.operation.kind,
        label: input.operation.label,
        path: input.operation.path,
      }
    : { kind: input.operation.kind, assetId: input.operation.assetId };
  return createHash('sha256').update(JSON.stringify({
    draftId: input.draftId,
    uploadIntentId: input.uploadIntentId,
    expectedRevision: input.expectedRevision,
    operation,
  })).digest('hex');
}

export function createWorkshopImageAttachmentOperations<Transaction>(
  options: CreateWorkshopImageAttachmentOperationsOptions<Transaction>,
): WorkshopImageAttachmentOperations {
  const {
    persistence,
    requestIdentity,
    environment: deploymentEnvironment,
    deferCleanupOutbox,
    generateId = uuidV7,
    now = () => new Date(),
  } = options;

  const cancelUpload = Effect.fn('assets.cancel-image-upload')(function* (
    request: Request,
    command: CancelImageUploadCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) {
    const mutation = yield* runCommittedImageMutation(
      requestIdentity,
      request,
      environment,
      (actor, transaction) => Effect.map(
        imagePersistenceStep(() => persistence.cancelUpload(transaction, {
          actor,
          environment: deploymentEnvironment,
          uploadIntentId: command.uploadIntentId,
          cancelledAt: now(),
          gcOutboxId: generateId(),
        })),
        (cancelled) => Object.freeze({
          value: cancelledImageUploadSchemaV1.parse({
            schemaVersion: 1,
            data: {
              uploadIntentId: cancelled.uploadIntentId,
              status: 'expired',
            },
          }),
          gcOutboxId: cancelled.gcOutboxId,
        }),
      ),
    );
    deferCommittedCleanupOutbox(mutation.gcOutboxId, deferCleanupOutbox);
    return mutation.value;
  });

  const attachImage = Effect.fn('assets.attach-image')(function* (
    request: Request,
    command: AttachNormalizedImageCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) {
    const mutation = yield* runCommittedImageMutation(
      requestIdentity,
      request,
      environment,
      (actor, transaction) => Effect.gen(function* () {
        const operation = command.operation.kind === 'create'
          ? { ...command.operation, assetId: asAssetId(generateId) }
          : command.operation;
        const persisted = yield* imagePersistenceStep(() => persistence.attachImage(transaction, {
          actor,
          environment: deploymentEnvironment,
          draftId: command.draftId,
          uploadIntentId: command.uploadIntentId,
          expectedRevision: command.expectedRevision,
          operation,
          mutationFingerprint: attachMutationFingerprint(command),
          attachedAt: now(),
          gcOutboxId: generateId(),
        }));
        return Object.freeze({
          value: attachedNormalizedImageSchemaV1.parse({
            schemaVersion: 1,
            data: { ...persisted.attachment, status: 'attached' },
          }),
          gcOutboxId: persisted.gcOutboxId,
        });
      }),
    );
    deferCommittedCleanupOutbox(mutation.gcOutboxId, deferCleanupOutbox);
    return mutation.value;
  });

  return Object.freeze({
    cancelUpload: promiseFunction(cancelUpload),
    attachImage: promiseFunction(attachImage),
  });
}

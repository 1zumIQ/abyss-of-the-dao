import 'server-only';

import { WorkshopImageError } from '@daoyuan/domain/assets';
import type {
  ServerOwnedBlobPathname,
  WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { v7 as uuidV7 } from 'uuid';

import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';

import { runWorkshopAssetCallWithin } from './deadline';

import {
  deferCommittedCleanupOutbox,
  type WorkshopCleanupOutboxDeferrer,
  type WorkshopImageClock,
  type WorkshopImageIdGenerator,
  type WorkshopImageTransactionRunner,
} from './operation-primitives';
import type {
  PrivateImageGcResult,
  WorkshopImageMaintenancePersistence,
} from './persistence';

const DELETE_CONFIRMATION_TIMEOUT_MS = 45 * 1_000;

export type WorkshopImageCleanupResult = PrivateImageGcResult;

export type WorkshopImageAssetMaintenanceOperations = Readonly<{
  runExpiryCleanup: (uploadIntentId: string) => Promise<WorkshopImageCleanupResult>;
  runGcCleanup: (privateObjectId: string) => Promise<WorkshopImageCleanupResult>;
}>;

type CreateWorkshopImageAssetMaintenanceOptions<Transaction> = Readonly<{
  persistence: WorkshopImageMaintenancePersistence<Transaction>;
  privateStore: WorkshopBlobStorePort<'private'>;
  environment: 'preview' | 'production';
  runTransaction: WorkshopImageTransactionRunner<Transaction>;
  deferCleanupOutbox?: WorkshopCleanupOutboxDeferrer;
  generateId?: WorkshopImageIdGenerator;
  now?: WorkshopImageClock;
  /** Runs the deletion check's deadline; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

export function createWorkshopImageAssetMaintenanceOperations<Transaction>(
  options: CreateWorkshopImageAssetMaintenanceOptions<Transaction>,
): WorkshopImageAssetMaintenanceOperations {
  const {
    persistence,
    privateStore,
    environment,
    runTransaction,
    deferCleanupOutbox,
    generateId = uuidV7,
    now = () => new Date(),
    runner = liveRunner,
  } = options;

  async function deleteBlobAndConfirm(pathname: ServerOwnedBlobPathname) {
    try {
      // Await the actual mutation. Abandoning an in-flight R2 delete could let
      // it outlive the transaction protecting this reusable pathname.
      await privateStore.delete(pathname, { waitForCompletion: true });
    } catch (cause) {
      return { cause, phase: 'blob_delete' as const };
    }
    try {
      const remaining = await runWorkshopAssetCallWithin(
        (signal) => privateStore.head(pathname, { signal }),
        { operation: 'blob_delete_verify', durationMs: DELETE_CONFIRMATION_TIMEOUT_MS },
        { runner },
      );
      if (remaining) {
        throw new WorkshopImageError(
          'PRIVATE_IMAGE_NOT_AVAILABLE',
          'Workshop Blob deletion could not be verified',
        );
      }
    } catch (cause) {
      return { cause, phase: 'blob_delete_verify' as const };
    }
    return null;
  }

  return Object.freeze({
    async runExpiryCleanup(uploadIntentId) {
      const result = await runTransaction((transaction) => (
        persistence.expireUpload(transaction, {
          environment,
          uploadIntentId,
          now: now(),
          gcOutboxId: generateId(),
        })
      ));
      if (result.status === 'completed') {
        deferCommittedCleanupOutbox(result.gcOutboxId, deferCleanupOutbox);
        return Object.freeze({ status: 'completed' as const });
      }
      return result;
    },

    runGcCleanup(privateObjectId) {
      return runTransaction((transaction) => persistence.deletePrivateImage(
        transaction,
        { environment, privateObjectId, now: now() },
        deleteBlobAndConfirm,
        now,
      ));
    },
  });
}

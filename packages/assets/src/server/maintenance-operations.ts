import 'server-only';

import * as Effect from 'effect/Effect';

import { WorkshopImageError } from '@daoyuan/domain/assets';
import type {
  ServerOwnedBlobPathname,
  WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { v7 as uuidV7 } from 'uuid';

import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { workshopAssetCallWithin } from './deadline';

import {
  deferCommittedCleanupOutbox,
  type WorkshopCleanupOutboxDeferrer,
  type WorkshopImageClock,
  type WorkshopImageIdGenerator,
  type WorkshopImageTransactionRunner,
} from './operation-primitives';
import type {
  PrivateImageGcFailure,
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

  function deleteBlobAndConfirm(pathname: ServerOwnedBlobPathname): Effect.Effect<PrivateImageGcFailure | null> {
    // Await the actual mutation. Abandoning an in-flight R2 delete could let
    // it outlive the transaction protecting this reusable pathname.
    const deleted = portStep(() => privateStore.delete(pathname, { waitForCompletion: true })).pipe(
      Effect.mapError((cause) => ({ cause, phase: 'blob_delete' as const })),
    );
    const verified = workshopAssetCallWithin(
      (signal) => privateStore.head(pathname, { signal }),
      { operation: 'blob_delete_verify', durationMs: DELETE_CONFIRMATION_TIMEOUT_MS },
    ).pipe(
      Effect.flatMap((remaining) => remaining
        ? Effect.fail(new WorkshopImageError(
            'PRIVATE_IMAGE_NOT_AVAILABLE',
            'Workshop Blob deletion could not be verified',
          ))
        : Effect.void),
      Effect.mapError((cause) => ({ cause, phase: 'blob_delete_verify' as const })),
    );
    return deleted.pipe(
      Effect.andThen(verified),
      Effect.as(null),
      Effect.catch((failure: PrivateImageGcFailure) => Effect.succeed(failure)),
    );
  }

  const runExpiryCleanup = Effect.fn('assets.run-expiry-cleanup')(function* (uploadIntentId: string) {
    const result = yield* portStep(() => runTransaction((transaction) => (
      persistence.expireUpload(transaction, {
        environment,
        uploadIntentId,
        now: now(),
        gcOutboxId: generateId(),
      })
    )));
    if (result.status === 'completed') {
      deferCommittedCleanupOutbox(result.gcOutboxId, deferCleanupOutbox);
      return Object.freeze({ status: 'completed' as const });
    }
    return result;
  });

  return Object.freeze({
    runExpiryCleanup: promiseFunction(runExpiryCleanup),

    runGcCleanup(privateObjectId) {
      return runTransaction((transaction) => persistence.deletePrivateImage(
        transaction,
        { environment, privateObjectId, now: now() },
        (pathname) => runPromise(deleteBlobAndConfirm(pathname), { runner }),
        now,
      ));
    },
  });
}

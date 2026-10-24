import 'server-only';

import { WorkshopImageError } from '@/modules/assets/domain';
import type {
  ServerOwnedBlobPathname,
  WorkshopBlobStorePort,
} from '@/platform/blob';
import { v7 as uuidV7 } from 'uuid';

import {
  deferCommittedCleanupOutbox,
  type WorkshopCleanupOutboxDeferrer,
  type WorkshopImageClock,
  type WorkshopImageIdGenerator,
  type WorkshopImageTransactionRunner,
} from './operation-primitives';
import type {
  PrivateImageGcClaim,
  WorkshopImageMaintenancePersistence,
} from './persistence';

const PRIVATE_IMAGE_GC_LEASE_MS = 5 * 60 * 1_000;
const MAINTENANCE_ITEM_TIMEOUT_MS = 45 * 1_000;
const MAINTENANCE_RETRY_BASE_MS = 60 * 1_000;
const MAINTENANCE_RETRY_MAX_MS = 60 * 60 * 1_000;

/** The provider failure a retryable GC settled, for the Queue consumer to report. */
export type WorkshopImageCleanupFailure = Readonly<{
  /** In memory only; never persisted or sent in a Queue message. */
  cause: unknown;
  phase: 'blob_delete' | 'blob_delete_verify';
  /** Durable delete attempts, including this one. */
  deleteAttempt: number;
}>;

export type WorkshopImageCleanupResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'lease_held'; retryAt: Date }>
  | Readonly<{ status: 'retryable'; retryAt: Date; failure?: WorkshopImageCleanupFailure }>;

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
  maintenanceItemTimeoutMs?: number;
}>;

function requireMaintenanceItemTimeout(timeoutMs: number): number {
  if (
    !Number.isSafeInteger(timeoutMs)
    || timeoutMs <= 0
    || timeoutMs > MAINTENANCE_ITEM_TIMEOUT_MS
  ) {
    throw new RangeError(
      `Maintenance item timeout must be between 1 and ${MAINTENANCE_ITEM_TIMEOUT_MS}`,
    );
  }
  return timeoutMs;
}

function maintenanceRetryAt(failedAt: Date, attemptCount: number): Date {
  const exponent = Math.max(0, Math.min(attemptCount - 1, 30));
  const delay = Math.min(
    MAINTENANCE_RETRY_BASE_MS * (2 ** exponent),
    MAINTENANCE_RETRY_MAX_MS,
  );
  return new Date(failedAt.getTime() + delay);
}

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
  } = options;
  const maintenanceItemTimeoutMs = requireMaintenanceItemTimeout(
    options.maintenanceItemTimeoutMs ?? MAINTENANCE_ITEM_TIMEOUT_MS,
  );

  async function deleteBlobAndConfirm(
    pathname: ServerOwnedBlobPathname,
    signal: AbortSignal,
    onPhase: (phase: WorkshopImageCleanupFailure['phase']) => void,
  ): Promise<void> {
    onPhase('blob_delete');
    await privateStore.delete(pathname, { signal });
    onPhase('blob_delete_verify');
    if (await privateStore.head(pathname, { signal })) {
      throw new WorkshopImageError(
        'PRIVATE_IMAGE_NOT_AVAILABLE',
        'Workshop Blob deletion could not be verified',
      );
    }
  }

  async function settleProviderFailure(
    candidate: PrivateImageGcClaim,
    providerError: unknown,
    phase: WorkshopImageCleanupFailure['phase'],
  ): Promise<WorkshopImageCleanupResult> {
    const failedAt = now();
    const settlement = await runTransaction(
      (transaction) => persistence.failPrivateImageGc(transaction, {
        privateObjectId: candidate.privateObjectId,
        leaseId: candidate.leaseId,
        failureCode: 'BLOB_DELETE_FAILED',
        failedAt,
        nextAttemptAt: maintenanceRetryAt(
          failedAt,
          candidate.deleteAttemptCount,
        ),
      }),
    );
    if (settlement === null) {
      throw providerError;
    }
    return Object.freeze({
      status: 'retryable' as const,
      retryAt: settlement.retryAt,
      failure: Object.freeze({
        cause: providerError,
        phase,
        deleteAttempt: candidate.deleteAttemptCount,
      }),
    });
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

    async runGcCleanup(privateObjectId) {
      const claimedAt = now();
      const leaseId = generateId();
      const claimResult = await runTransaction(
        (transaction) => persistence.claimPrivateImageGc(transaction, {
          environment,
          privateObjectId,
          now: claimedAt,
          leaseId,
          leaseExpiresAt: new Date(claimedAt.getTime() + PRIVATE_IMAGE_GC_LEASE_MS),
        }),
      );
      if (claimResult.status !== 'claimed') return claimResult;

      const candidate = claimResult.cleanup;
      const signal = AbortSignal.timeout(maintenanceItemTimeoutMs);
      let phase: WorkshopImageCleanupFailure['phase'] = 'blob_delete';
      try {
        await deleteBlobAndConfirm(candidate.pathname, signal, (next) => { phase = next; });
      } catch (providerError) {
        return settleProviderFailure(candidate, providerError, phase);
      }

      const completedAt = now();
      const settlement = await runTransaction(
        (transaction) => persistence.completePrivateImageGc(transaction, {
          privateObjectId: candidate.privateObjectId,
          leaseId: candidate.leaseId,
          completedAt,
        }),
      );
      if (settlement === null) {
        // The object is confirmed deleted; only the lease-fenced completion was lost.
        throw Object.assign(new Error('Workshop private image GC settlement is uncertain'), {
          deletionConfirmed: true,
          deleteAttempt: candidate.deleteAttemptCount,
        });
      }
      return settlement;
    },
  });
}

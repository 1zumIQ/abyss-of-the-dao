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
import type { WorkshopImageMaintenancePersistence } from './persistence';

const PRIVATE_IMAGE_GC_LEASE_MS = 5 * 60 * 1_000;
const EXPIRED_UPLOAD_CLEANUP_LEASE_MS = 5 * 60 * 1_000;
const MAINTENANCE_ITEM_TIMEOUT_MS = 45 * 1_000;
const MAINTENANCE_RETRY_BASE_MS = 60 * 1_000;
const MAINTENANCE_RETRY_MAX_MS = 60 * 60 * 1_000;
const ABANDONED_RECONCILIATION_INTERVAL_MS = 60 * 60 * 1_000;
const RAW_RECONCILIATION_INTERVAL_MS = 60 * 60 * 1_000;

export type WorkshopImageCleanupResult =
  | Readonly<{ status: 'completed' }>
  | Readonly<{ status: 'terminal' }>
  | Readonly<{ status: 'not_due'; retryAt: Date }>
  | Readonly<{ status: 'lease_held'; retryAt: Date }>
  | Readonly<{
      status: 'retryable';
      retryAt: Date;
      reason: 'continuation' | 'provider_failure';
    }>;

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
  ): Promise<void> {
    await privateStore.delete(pathname, { signal });
    if (await privateStore.head(pathname, { signal })) {
      throw new WorkshopImageError(
        'PRIVATE_IMAGE_NOT_AVAILABLE',
        'Workshop Blob deletion could not be verified',
      );
    }
  }

  return Object.freeze({
    async runExpiryCleanup(uploadIntentId) {
      const claimedAt = now();
      const cleanupLeaseId = generateId();
      const claimResult = await runTransaction((transaction) => (
        persistence.claimExpiredUpload(transaction, {
          environment,
          uploadIntentId,
          now: claimedAt,
          cleanupLeaseId,
          cleanupLeaseExpiresAt: new Date(
            claimedAt.getTime() + EXPIRED_UPLOAD_CLEANUP_LEASE_MS,
          ),
          gcOutboxId: generateId(),
        })
      ));
      if ('gcOutboxId' in claimResult) {
        deferCommittedCleanupOutbox(claimResult.gcOutboxId, deferCleanupOutbox);
      }
      if (claimResult.status !== 'claimed') {
        return claimResult.status === 'completed'
          ? Object.freeze({ status: 'completed' as const })
          : claimResult;
      }

      const candidate = claimResult.cleanup;
      const signal = AbortSignal.timeout(maintenanceItemTimeoutMs);
      try {
        await deleteBlobAndConfirm(candidate.quarantinePathname, signal);
      } catch (providerError) {
        const failedAt = now();
        const settlement = await runTransaction(
          (transaction) => persistence.failExpiredUpload(transaction, {
            uploadIntentId: candidate.uploadIntentId,
            cleanupLeaseId: candidate.cleanupLeaseId,
            failureCode: 'BLOB_DELETE_FAILED',
            failedAt,
            nextAttemptAt: maintenanceRetryAt(
              failedAt,
              candidate.cleanupAttemptCount,
            ),
          }),
        );
        if (settlement === null || settlement.status !== 'retryable') {
          throw providerError;
        }
        return Object.freeze({
          status: 'retryable' as const,
          retryAt: settlement.retryAt,
          reason: 'provider_failure' as const,
        });
      }

      const completedAt = now();
      const settlement = await runTransaction(
        (transaction) => persistence.completeExpiredUpload(transaction, {
          uploadIntentId: candidate.uploadIntentId,
          cleanupLeaseId: candidate.cleanupLeaseId,
          completedAt,
          nextAttemptAt: new Date(
            completedAt.getTime() + RAW_RECONCILIATION_INTERVAL_MS,
          ),
        }),
      );
      if (settlement === null) {
        throw new Error('Workshop upload expiry settlement is uncertain');
      }
      return settlement.status === 'completed'
        ? settlement
        : Object.freeze({
            status: 'retryable' as const,
            retryAt: settlement.retryAt,
            reason: 'continuation' as const,
          });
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
      try {
        await deleteBlobAndConfirm(candidate.pathname, signal);
      } catch (providerError) {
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
        if (settlement === null || settlement.status !== 'retryable') {
          throw providerError;
        }
        return Object.freeze({
          status: 'retryable' as const,
          retryAt: settlement.retryAt,
          reason: 'provider_failure' as const,
        });
      }

      const completedAt = now();
      const settlement = await runTransaction(
        (transaction) => persistence.completePrivateImageGc(transaction, {
          privateObjectId: candidate.privateObjectId,
          leaseId: candidate.leaseId,
          completedAt,
          nextAttemptAt: new Date(
            completedAt.getTime() + ABANDONED_RECONCILIATION_INTERVAL_MS,
          ),
        }),
      );
      if (settlement === null) {
        throw new Error('Workshop private image GC settlement is uncertain');
      }
      return settlement.status === 'completed'
        ? settlement
        : Object.freeze({
            status: 'retryable' as const,
            retryAt: settlement.retryAt,
            reason: 'continuation' as const,
          });
    },
  });
}

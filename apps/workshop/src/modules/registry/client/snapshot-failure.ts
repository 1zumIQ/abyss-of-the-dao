import { WorkshopCryptoError, type WorkshopCryptoFailureReason } from '@daoyuan/catalog/embed/protocol/workshop-crypto';

export type WorkshopRegistrySnapshotFailureReason =
  | WorkshopCryptoFailureReason
  | 'BUILD_TRUST_INVALID'
  | 'DESCRIPTOR_SOURCE_UNAVAILABLE'
  | 'DESCRIPTOR_RESPONSE_INVALID'
  | 'DESCRIPTOR_TRUST_MISMATCH'
  | 'DESCRIPTOR_KEY_UNTRUSTED'
  | 'DESCRIPTOR_SIGNATURE_INVALID'
  | 'DESCRIPTOR_NOT_YET_VALID'
  | 'DESCRIPTOR_EXPIRED'
  | 'INDEX_SOURCE_UNAVAILABLE'
  | 'INDEX_RESPONSE_INVALID'
  | 'INDEX_INTEGRITY_INVALID'
  | 'SNAPSHOT_ABORTED'
  | 'UNKNOWN';

/**
 * Privacy-safe failure identity for the browser Registry acceptance path.
 * Only the stable reason and diagnostic identity are projected to UI and reports. The optional
 * cause retains the original failure for local Console inspection.
 */
export class WorkshopRegistrySnapshotUnavailableError extends Error {
  readonly code = 'WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE' as const;
  failureId?: string;
  readonly reportedByServer: boolean;
  diagnostic?: {
    phase: 'descriptor-fetch' | 'descriptor-read' | 'descriptor-verify'
      | 'index-fetch' | 'index-read' | 'index-verify';
    descriptorBytes?: number;
    expectedIndexBytes?: number;
    indexBytes?: number;
    httpStatus?: number;
    deadlineMs?: number;
  };
  /** Consumer that requested the same pending load, without implying its final outcome. */
  previewConsumer?: Readonly<{
    operation: 'local_preview_start';
    stage: 'registry-load';
  }>;

  constructor(
    readonly reason: WorkshopRegistrySnapshotFailureReason = 'UNKNOWN',
    options?: ErrorOptions & Readonly<{ failureId?: string | null }>,
  ) {
    super(`Workshop Registry content is temporarily unavailable: ${reason}`, options);
    this.name = 'WorkshopRegistrySnapshotUnavailableError';
    this.failureId = options?.failureId ?? undefined;
    this.reportedByServer = Boolean(options?.failureId);
  }
}

export function asWorkshopRegistrySnapshotUnavailableError(
  error: unknown,
  fallback: WorkshopRegistrySnapshotFailureReason,
): WorkshopRegistrySnapshotUnavailableError {
  return error instanceof WorkshopRegistrySnapshotUnavailableError
    ? error
    : new WorkshopRegistrySnapshotUnavailableError(
        error instanceof WorkshopCryptoError ? error.reason : fallback,
        { cause: error },
      );
}

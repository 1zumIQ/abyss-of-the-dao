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
 * Only the stable reason is projected to UI and remote reports. The optional
 * cause retains the original failure for local Console inspection.
 */
export class WorkshopRegistrySnapshotUnavailableError extends Error {
  readonly code = 'WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE' as const;

  constructor(
    readonly reason: WorkshopRegistrySnapshotFailureReason = 'UNKNOWN',
    options?: ErrorOptions,
  ) {
    super('Workshop Registry content is temporarily unavailable', options);
    this.name = 'WorkshopRegistrySnapshotUnavailableError';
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

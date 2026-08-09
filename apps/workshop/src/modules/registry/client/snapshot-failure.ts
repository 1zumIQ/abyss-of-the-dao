export type WorkshopRegistrySnapshotFailureReason =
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
 * Cryptographic material and verifier details deliberately remain outside the
 * error surface; callers may retain only this stable reason code.
 */
export class WorkshopRegistrySnapshotUnavailableError extends Error {
  readonly code = 'WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE' as const;

  constructor(
    readonly reason: WorkshopRegistrySnapshotFailureReason = 'UNKNOWN',
  ) {
    super('Workshop Registry content is temporarily unavailable');
    this.name = 'WorkshopRegistrySnapshotUnavailableError';
  }
}

export function asWorkshopRegistrySnapshotUnavailableError(
  error: unknown,
  fallback: WorkshopRegistrySnapshotFailureReason,
): WorkshopRegistrySnapshotUnavailableError {
  return error instanceof WorkshopRegistrySnapshotUnavailableError
    ? error
    : new WorkshopRegistrySnapshotUnavailableError(fallback);
}

import { CryptoOperationError, type CryptoFailureReason } from '@daoyuan/crypto/errors';

export type WorkshopRegistrySnapshotFailureReason =
  | CryptoFailureReason
  | 'BUILD_TRUST_INVALID'
  | 'DESCRIPTOR_SOURCE_UNAVAILABLE'
  | 'DESCRIPTOR_TRANSFER_INTERRUPTED'
  | 'DESCRIPTOR_RESPONSE_INVALID'
  | 'DESCRIPTOR_TRUST_MISMATCH'
  | 'DESCRIPTOR_KEY_UNTRUSTED'
  | 'DESCRIPTOR_SIGNATURE_INVALID'
  | 'DESCRIPTOR_NOT_YET_VALID'
  | 'DESCRIPTOR_EXPIRED'
  | 'INDEX_SOURCE_UNAVAILABLE'
  | 'INDEX_TRANSFER_INTERRUPTED'
  | 'INDEX_RESPONSE_INVALID'
  | 'INDEX_INTEGRITY_INVALID'
  | 'SNAPSHOT_ABORTED'
  | 'UNKNOWN';

/** The step of a snapshot load that failed. */
export type WorkshopRegistrySnapshotStage =
  | 'descriptor-fetch' | 'descriptor-read' | 'descriptor-verify'
  | 'index-fetch' | 'index-read' | 'index-verify';

/**
 * Privacy-safe failure identity for the browser Registry acceptance path.
 * Only the stable reason, stage and diagnostic identity are projected to UI and reports. The optional
 * cause retains the original failure for local Console inspection. Browsing
 * and Local Preview both load the snapshot, so it names itself as a component.
 */
export class WorkshopRegistrySnapshotUnavailableError extends Error {
  readonly _tag = 'WorkshopRegistrySnapshotUnavailableError' as const;
  readonly component = 'registry_snapshot' as const;
  readonly code = 'WORKSHOP_REGISTRY_SNAPSHOT_UNAVAILABLE' as const;
  failureId?: string;
  readonly reportedByServer: boolean;
  /** Absent for a failure outside the network load, such as an invalid build trust root. */
  stage?: WorkshopRegistrySnapshotStage;
  diagnostic?: {
    /** The verified sizes: absent for a body that did not arrive whole. */
    descriptorBytes?: number;
    expectedIndexBytes?: number;
    indexBytes?: number;
    /** What arrived of the body that failed, and the length its response declared. */
    bytesRead?: number;
    declaredBytes?: number;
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
        error instanceof CryptoOperationError ? error.reason : fallback,
        { cause: error },
      );
}

import type { z } from 'zod';
import type { localSnapshotResourceViolationSchema } from './limits';

// Shared by Worker diagnostics and initial UI failure presentation. Keep this
// vocabulary independent of Worker message schemas and transport codecs.
export const workshopPreviewFailureStageCodes = Object.freeze({
  'snapshot-decode': 'TAVERN_SNAPSHOT_DECODE_FAILED',
  'snapshot-import': 'TAVERN_SNAPSHOT_IMPORT_FAILED',
  'release-document-load': 'RELEASE_DOCUMENT_LOAD_FAILED',
  'automatic-check': 'AUTOMATIC_CHECK_FAILED',
} as const);

/** Why the Worker refused a selection, restore or document reply. */
export const packageSelectionFailureReasons = [
  'builtin-version-fixed',
  'card-unsupported',
  'content-not-loaded',
  'core-incompatible',
  'document-reply-mismatched',
  'original-unavailable',
  'original-unreachable',
  'package-unavailable',
  'package-unknown',
  'preset-only-package',
  'release-not-loaded',
  'release-unavailable',
  'target-not-restorable',
] as const;
export type PackageSelectionFailureReason = typeof packageSelectionFailureReasons[number];

/** Why the page could not read a batch of release documents. */
export const releaseDocumentLoadFailureReasons = [
  'batch-timeout',
  'byte-length-mismatch',
  'count-mismatch',
  'request-failed',
  'request-timeout',
  'resource-invalid',
  'size-limit-exceeded',
] as const;
export type ReleaseDocumentLoadFailureReason = typeof releaseDocumentLoadFailureReasons[number];

/** Why the automatic draw-list change was left out of a plan that stays usable. */
export const poolFallbackReasons = [
  ...releaseDocumentLoadFailureReasons,
  'document-verification-failed',
  'resolution-incomplete',
] as const;

export type WorkshopPreviewImportStage = keyof typeof workshopPreviewFailureStageCodes;

export const localSnapshotDecodeErrorKindByCode = Object.freeze({
  LOCAL_SNAPSHOT_FILE_INVALID: 'input',
  LOCAL_SNAPSHOT_FILE_READ_FAILED: 'io',
  LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED: 'resource-limit',
  LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED: 'resource-limit',
  LOCAL_SNAPSHOT_INVALID_UTF8: 'encoding',
  LOCAL_SNAPSHOT_INVALID_JSON: 'syntax',
  LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED: 'resource-limit',
  LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED: 'resource-limit',
  LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED: 'resource-limit',
  LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED: 'resource-limit',
  LOCAL_SNAPSHOT_CARD_INVALID: 'schema',
} as const);

export type LocalSnapshotDecodeErrorCode = keyof typeof localSnapshotDecodeErrorKindByCode;
type LocalSnapshotDecodeErrorKind = typeof localSnapshotDecodeErrorKindByCode[LocalSnapshotDecodeErrorCode];
export const localSnapshotDecodeErrorCodes = Object.keys(localSnapshotDecodeErrorKindByCode) as LocalSnapshotDecodeErrorCode[];
export type LocalSnapshotResourceViolation = Readonly<z.output<typeof localSnapshotResourceViolationSchema>>;

type LocalSnapshotDecodeErrorOptions = ErrorOptions & Readonly<{
  resourceViolation?: LocalSnapshotResourceViolation;
}>;

/**
 * A local input rejection. It never represents a dependency-resolution verdict
 * and deliberately carries no file name, JSON path, or private input excerpt.
 */
export class LocalSnapshotDecodeError extends Error {
  readonly kind: LocalSnapshotDecodeErrorKind;
  readonly resourceViolation: LocalSnapshotResourceViolation | undefined;

  constructor(
    readonly code: LocalSnapshotDecodeErrorCode,
    message: string,
    options?: LocalSnapshotDecodeErrorOptions,
  ) {
    super(message, options);
    this.name = 'LocalSnapshotDecodeError';
    this.kind = localSnapshotDecodeErrorKindByCode[code];
    this.resourceViolation = options?.resourceViolation;
  }
}

export function isLocalSnapshotDecodeError(
  error: unknown,
): error is LocalSnapshotDecodeError {
  return error instanceof LocalSnapshotDecodeError;
}

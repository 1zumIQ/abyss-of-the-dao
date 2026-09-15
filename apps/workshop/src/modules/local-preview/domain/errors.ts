import type { LocalSnapshotResourceName } from './limits';

// Shared by Worker diagnostics and initial UI failure presentation. Keep this
// vocabulary independent of Worker message schemas and transport codecs.
export const workshopPreviewFailureStageCodes = Object.freeze({
  'snapshot-decode': 'TAVERN_SNAPSHOT_DECODE_FAILED',
  'snapshot-import': 'TAVERN_SNAPSHOT_IMPORT_FAILED',
  'release-document-load': 'RELEASE_DOCUMENT_LOAD_FAILED',
  'automatic-check': 'AUTOMATIC_CHECK_FAILED',
} as const);

export type WorkshopPreviewImportStage = keyof typeof workshopPreviewFailureStageCodes;

export const localSnapshotDecodeErrorCodes = [
  'LOCAL_SNAPSHOT_FILE_INVALID',
  'LOCAL_SNAPSHOT_FILE_READ_FAILED',
  'LOCAL_SNAPSHOT_DECLARED_BYTES_EXCEEDED',
  'LOCAL_SNAPSHOT_INPUT_BYTES_EXCEEDED',
  'LOCAL_SNAPSHOT_INVALID_UTF8',
  'LOCAL_SNAPSHOT_INVALID_JSON',
  'LOCAL_SNAPSHOT_JSON_DEPTH_EXCEEDED',
  'LOCAL_SNAPSHOT_JSON_NODE_LIMIT_EXCEEDED',
  'LOCAL_SNAPSHOT_JSON_STRING_LIMIT_EXCEEDED',
  'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED',
  'LOCAL_SNAPSHOT_CARD_INVALID',
] as const;

export type LocalSnapshotDecodeErrorCode =
  typeof localSnapshotDecodeErrorCodes[number];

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
} satisfies Record<LocalSnapshotDecodeErrorCode, LocalSnapshotDecodeErrorKind>);

export type LocalSnapshotDecodeErrorKind =
  | 'input'
  | 'io'
  | 'encoding'
  | 'syntax'
  | 'schema'
  | 'resource-limit';

export type LocalSnapshotResourceViolation = Readonly<{
  resource: LocalSnapshotResourceName;
  limit: number;
  actual: number;
  stage: 'file-preflight' | 'decoded-input' | 'json-structure';
}>;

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

export const workshopPreviewFailureStageCodes = Object.freeze({
  'snapshot-decode': 'TAVERN_SNAPSHOT_DECODE_FAILED',
  'snapshot-import': 'TAVERN_SNAPSHOT_IMPORT_FAILED',
  'release-document-load': 'RELEASE_DOCUMENT_LOAD_FAILED',
  'automatic-check': 'AUTOMATIC_CHECK_FAILED',
} as const);

export type WorkshopPreviewImportStage = keyof typeof workshopPreviewFailureStageCodes;

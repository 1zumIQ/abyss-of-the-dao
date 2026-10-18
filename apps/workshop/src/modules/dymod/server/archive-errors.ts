import 'server-only';

export type DymodArchiveErrorCode =
  | 'ARTIFACT_EMPTY'
  | 'ARTIFACT_HASH_MISMATCH'
  | 'ARTIFACT_TOO_LARGE'
  | 'ARCHIVE_STRUCTURE_INVALID'
  | 'ARCHIVE_ENTRY_LIMIT_EXCEEDED'
  | 'ARCHIVE_METADATA_INVALID'
  | 'ARCHIVE_PATH_INVALID'
  | 'MANIFEST_INVALID'
  | 'MANIFEST_NOT_CANONICAL'
  | 'SIGNATURE_INVALID'
  | 'FILE_INVENTORY_INVALID'
  | 'FILE_INTEGRITY_INVALID'
  | 'FILE_CONTENT_INVALID'
  | 'SEMANTIC_CLOSURE_INVALID'
  | 'RESOURCE_CLOSURE_INVALID'
  | 'DEPENDENCY_CLOSURE_INVALID';

export class DymodArchiveError extends Error {
  constructor(
    readonly code: DymodArchiveErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'DymodArchiveError';
  }
}

export function isDymodArchiveError(error: unknown): error is DymodArchiveError {
  return error instanceof DymodArchiveError;
}

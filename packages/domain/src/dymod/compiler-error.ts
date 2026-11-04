const ERROR_MESSAGES = {
  INPUT_INVALID: 'Dymod content compiler input is invalid',
  CONTENT_COMPILER_PROFILE_UNSUPPORTED: 'Dymod content compiler profile is unsupported',
  ORDERING_INVALID: 'Dymod content ordering is invalid',
  ASSET_CLOSURE_INVALID: 'Dymod asset references are not closed',
  PUBLIC_BLOB_CLOSURE_INVALID: 'Dymod public Blob metadata is not closed',
  README_RAW_HTML_FORBIDDEN: 'Dymod README raw HTML is forbidden',
  CSS_IMPORT_FORBIDDEN: 'Dymod CSS imports are forbidden',
  RESOURCE_REFERENCE_INVALID: 'Dymod resource reference is invalid',
  CONTENT_SERIALIZATION_FAILED: 'Dymod content serialization failed',
  CONTENT_LIMIT_EXCEEDED: 'Dymod compiled content exceeds its build profile',
} as const;

export class DymodContentCompilerError extends Error {
  constructor(
    readonly code: keyof typeof ERROR_MESSAGES,
    options?: ErrorOptions,
  ) {
    super(ERROR_MESSAGES[code], options);
    this.name = 'DymodContentCompilerError';
  }
}

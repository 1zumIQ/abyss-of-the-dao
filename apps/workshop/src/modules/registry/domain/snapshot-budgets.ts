import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
} from './snapshot-common';

type RegistryClientProfileBudgetName =
  | 'previewReleases'
  | 'previewReleaseDocumentBytes'
  | 'previewEntries';

export class RegistryClientProfileLimitExceededError extends RangeError {
  readonly code = 'CLIENT_PROFILE_LIMIT_EXCEEDED' as const;

  constructor(
    readonly budget: RegistryClientProfileBudgetName,
    readonly actual: number,
    readonly limit: number,
    options?: ErrorOptions,
  ) {
    super(`Registry client ${budget} limit exceeded: ${actual} > ${limit}`, options);
    this.name = 'RegistryClientProfileLimitExceededError';
  }
}

type RegistryPreviewClosureBudgetUsageV1 = Readonly<{
  releases: number;
  releaseDocumentBytes: number;
  entries: number;
}>;

/** Applies the complete client closure profile to already measured usage. */
export function assertRegistryPreviewClosureBudgetUsageV1(
  usage: RegistryPreviewClosureBudgetUsageV1,
): RegistryPreviewClosureBudgetUsageV1 {
  assertClientProfileBudget('previewReleases', usage.releases, REGISTRY_PREVIEW_MAX_RELEASES);
  assertClientProfileBudget(
    'previewReleaseDocumentBytes',
    usage.releaseDocumentBytes,
    REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  );
  assertClientProfileBudget('previewEntries', usage.entries, REGISTRY_PREVIEW_MAX_ENTRIES);
  return Object.freeze({ ...usage });
}

function assertClientProfileBudget(
  budget: RegistryClientProfileBudgetName,
  actual: number,
  limit: number,
): void {
  if (!Number.isSafeInteger(actual) || actual < 0) {
    throw new TypeError(`Registry ${budget} usage must be a non-negative safe integer`);
  }
  if (actual > limit) {
    throw new RegistryClientProfileLimitExceededError(budget, actual, limit);
  }
}

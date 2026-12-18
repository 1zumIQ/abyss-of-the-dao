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

export function registryDocumentBudgetViolation(releases: number, releaseDocumentBytes: number) {
  if (releases > REGISTRY_PREVIEW_MAX_RELEASES) {
    return { budget: 'releases', actual: releases, limit: REGISTRY_PREVIEW_MAX_RELEASES } as const;
  }
  if (releaseDocumentBytes > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) {
    return { budget: 'releaseDocumentBytes', actual: releaseDocumentBytes, limit: REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES } as const;
  }
}

/** Applies the complete client closure profile to already measured usage. */
export function assertRegistryPreviewClosureBudgetUsageV1(
  usage: RegistryPreviewClosureBudgetUsageV1,
): RegistryPreviewClosureBudgetUsageV1 {
  const { releases, releaseDocumentBytes, entries } = usage;
  for (const value of [releases, releaseDocumentBytes, entries]) {
    if (!Number.isSafeInteger(value) || value < 0) throw new TypeError('Registry usage must be a non-negative safe integer');
  }
  const violation = registryDocumentBudgetViolation(releases, releaseDocumentBytes);
  if (violation) throw new RegistryClientProfileLimitExceededError(
    violation.budget === 'releases' ? 'previewReleases' : 'previewReleaseDocumentBytes', violation.actual, violation.limit,
  );
  if (entries > REGISTRY_PREVIEW_MAX_ENTRIES) {
    throw new RegistryClientProfileLimitExceededError('previewEntries', entries, REGISTRY_PREVIEW_MAX_ENTRIES);
  }
  return Object.freeze({ ...usage });
}

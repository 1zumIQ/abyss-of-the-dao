import { describe, expect, it } from 'vitest';

import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
} from './snapshot-common';
import {
  RegistryClientProfileLimitExceededError,
  assertRegistryPreviewClosureBudgetUsageV1,
} from './snapshot-budgets';

describe('RegistrySnapshot preview closure budgets v1', () => {
  it.each([
    ['releases', REGISTRY_PREVIEW_MAX_RELEASES],
    ['releaseDocumentBytes', REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES],
    ['entries', REGISTRY_PREVIEW_MAX_ENTRIES],
  ] as const)('accepts closure %s at its cap and rejects cap + 1', (field, limit) => {
    const usage = { releases: 0, releaseDocumentBytes: 0, entries: 0 };

    expect(assertRegistryPreviewClosureBudgetUsageV1({
      ...usage,
      [field]: limit,
    })[field]).toBe(limit);
    expect(() => assertRegistryPreviewClosureBudgetUsageV1({
      ...usage,
      [field]: limit + 1,
    })).toThrow(RegistryClientProfileLimitExceededError);
  });

  it('rejects malformed counters instead of silently coercing them', () => {
    expect(() => assertRegistryPreviewClosureBudgetUsageV1({
      releases: 0.5,
      releaseDocumentBytes: 0,
      entries: 0,
    })).toThrow(TypeError);
  });
});

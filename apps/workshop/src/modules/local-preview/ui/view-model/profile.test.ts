import { describe, expect, it } from 'vitest';

import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  REGISTRY_PREVIEW_MAX_RELEASES,
} from '@/modules/registry/domain';
import {
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
} from '@/modules/local-preview/domain';

import {
  localPreviewDiagnosticCodeUniverseV1,
  localPreviewViewModelProfileV1,
} from './profile';

describe('local preview view-model profile', () => {
  it('derives every budget from the shared installation closure', () => {
    expect(localPreviewViewModelProfileV1).toMatchObject({
      graphNodes: REGISTRY_PREVIEW_MAX_RELEASES * 2,
      graphEdges: REGISTRY_PREVIEW_MAX_ENTRIES * 2,
      graphUnresolvedRelations: REGISTRY_PREVIEW_MAX_ENTRIES * 2,
      graphRelationFactsPerSide: REGISTRY_PREVIEW_MAX_ENTRIES,
      packageSelections: REGISTRY_PREVIEW_MAX_RELEASES * 2,
      diffNodeItems: REGISTRY_PREVIEW_MAX_RELEASES * 4,
      diffEntryItems: REGISTRY_PREVIEW_MAX_ENTRIES
        + LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries,
      diagnostics: localPreviewDiagnosticCodeUniverseV1.length,
    });
    expect(Object.values(localPreviewViewModelProfileV1).every(
      (limit) => Number.isSafeInteger(limit) && limit > 0,
    )).toBe(true);
  });

  it('bounds diagnostic codes by one closed, duplicate-free universe', () => {
    expect(localPreviewDiagnosticCodeUniverseV1.length).toBeGreaterThan(0);
    expect(new Set(localPreviewDiagnosticCodeUniverseV1).size)
      .toBe(localPreviewDiagnosticCodeUniverseV1.length);
    expect([...localPreviewDiagnosticCodeUniverseV1].sort())
      .toEqual([...localPreviewDiagnosticCodeUniverseV1]);
  });
});

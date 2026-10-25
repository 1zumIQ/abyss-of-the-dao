import { describe, expect, it } from 'vitest';

import {
  REGISTRY_PREVIEW_MAX_ENTRIES,
  REGISTRY_PREVIEW_MAX_RELEASES,
} from '@daoyuan/domain/registry/snapshot';
import {
  LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1,
} from '@/modules/local-preview/domain';

import {
  localPreviewDiagnosticCodeUniverseV1,
  localPreviewReportableProfileNamesV1,
  localPreviewViewModelProfileV1,
} from './profile';

describe('local preview view-model profile', () => {
  it('keeps every dimension in its structural relation to the closure budget', () => {
    const profile = localPreviewViewModelProfileV1;
    // Dimensions that count one side of the closure stay a multiple of that
    // side's ceiling, so raising the closure raises the view model with it.
    for (const [dimension, multiplier] of [
      ['graphNodes', 2],
      ['packageSelections', 2],
      ['diffNodeItems', 4],
    ] as const) {
      expect(profile[dimension] / REGISTRY_PREVIEW_MAX_RELEASES).toBe(multiplier);
    }
    for (const dimension of [
      'graphEdges',
      'graphUnresolvedRelations',
    ] as const) {
      expect(profile[dimension] / REGISTRY_PREVIEW_MAX_ENTRIES).toBe(2);
    }
    expect(profile.graphRelationFactsPerSide).toBe(REGISTRY_PREVIEW_MAX_ENTRIES);
    expect(profile.diffEntryItems).toBe(
      REGISTRY_PREVIEW_MAX_ENTRIES
      + LOCAL_SNAPSHOT_RESOURCE_LIMITS_V1.localEntries,
    );
    expect(profile.diagnostics).toBe(localPreviewDiagnosticCodeUniverseV1.length);
  });

  it('orders the dimensions so each guard bounds what it claims', () => {
    const profile = localPreviewViewModelProfileV1;
    // Constant-level relations only: a package-only installation fills the
    // install list exactly as much as the graph, and the graph is built first,
    // so the list's *ceiling* stays at or below the node ceiling — the list
    // itself can still carry one entry per intent-only removal (see the worker
    // test 'keeps an explicit removal of a never-installed package').
    // Edges and unresolved relations are the two-sided unions of the per-side
    // relation facts, and the diff's node list is the graph's own node set.
    expect(profile.packageSelections).toBeLessThanOrEqual(profile.graphNodes);
    expect(profile.graphRelationFactsPerSide).toBeLessThanOrEqual(profile.graphEdges);
    expect(profile.graphRelationFactsPerSide)
      .toBeLessThanOrEqual(profile.graphUnresolvedRelations);
    expect(profile.diffNodeItems).toBeGreaterThanOrEqual(profile.graphNodes);
    expect(profile.diffEntryItems)
      .toBeGreaterThanOrEqual(profile.graphRelationFactsPerSide);
  });

  it('keeps every dimension a positive count and pins the reported set', () => {
    for (const limit of Object.values(localPreviewViewModelProfileV1)) {
      expect(Number.isSafeInteger(limit) && limit > 0).toBe(true);
    }
    // What a check may blame is part of its failure contract: widening or
    // narrowing it is a deliberate edit, and every name must have a label.
    expect([...localPreviewReportableProfileNamesV1]).toEqual([
      'graphNodes',
      'graphRelationFactsPerSide',
      'packageSelections',
      'diffEntryItems',
    ]);
  });

  it('bounds diagnostic codes by one closed, duplicate-free universe', () => {
    expect(localPreviewDiagnosticCodeUniverseV1.length).toBeGreaterThan(0);
    expect(new Set(localPreviewDiagnosticCodeUniverseV1).size)
      .toBe(localPreviewDiagnosticCodeUniverseV1.length);
    expect([...localPreviewDiagnosticCodeUniverseV1].sort())
      .toEqual([...localPreviewDiagnosticCodeUniverseV1]);
  });
});

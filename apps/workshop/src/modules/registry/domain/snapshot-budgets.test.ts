import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

import { describe, expect, it } from 'vitest';

import {
  REGISTRY_BUDGET_WARNING_RATIO,
  REGISTRY_PROTOCOL_BUDGETS_V1,
  RegistryClientProfileLimitExceededError,
  RegistryProtocolBudgetExceededError,
  assessRegistryIndexBudgetUsageV1,
  assertRegistryPreviewClosureBudgetUsageV1,
  inspectRegistryIndexBudgetsV1,
  type RegistryIndexBudgetCountersV1,
  type RegistryIndexBudgetNameV1,
} from './index';

const sha = (character: string) => character.repeat(64);
const packageRecordId = '018f0000-0000-7000-8000-000000000001';

const emptyIndexCounters = Object.freeze({
  indexCanonicalBytes: 0,
  indexBrotliBytes: 0,
  packages: 0,
  releases: 0,
  releasesPerPackage: 0,
  relationEdges: 0,
  cardManifests: 0,
}) satisfies RegistryIndexBudgetCountersV1;

const indexBudgetNames = Object.freeze([
  'indexCanonicalBytes',
  'indexBrotliBytes',
  'packages',
  'releases',
  'releasesPerPackage',
  'relationEdges',
  'cardManifests',
] as const satisfies readonly RegistryIndexBudgetNameV1[]);

function availableRelease(version: string, availability: 'available' | 'yanked') {
  const common = {
    version,
    availability,
    displayName: `Budget release ${version}`,
    summary: 'Budget accounting fixture',
    publishedAt: '2026-07-20T00:00:00.000Z',
    counts: {
      dependencies: 1,
      conflicts: 0,
      worldbookEntries: 0,
      characterEntries: 0,
      regexEntries: 1,
      styles: 0,
      assets: 0,
    },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    releaseDocument: {
      pathname:
        `packages/${packageRecordId}/releases/${version}/release-document.json`,
      sha256: sha(version === '2.0.0' ? 'a' : 'b'),
      byteLength: 1_024,
      mediaType: 'application/json',
    },
  } as const;
  return availability === 'available'
    ? {
        ...common,
        artifact: {
          pathname: `packages/${packageRecordId}/releases/${version}/artifact.dymod`,
          sha256: sha('c'),
          byteLength: 2_048,
          mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
        },
      } as const
    : {
        ...common,
        artifact: {
          sha256: sha('d'),
          byteLength: 2_048,
          mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
        },
      } as const;
}

describe('RegistrySnapshot protocol budgets v1', () => {
  it.each(indexBudgetNames)('accepts %s at its cap and rejects cap + 1', (budget) => {
    const limit = REGISTRY_PROTOCOL_BUDGETS_V1[budget];
    expect(assessRegistryIndexBudgetUsageV1({
      ...emptyIndexCounters,
      [budget]: limit,
    }).warningBudgets).toContain(budget);

    expect(() => assessRegistryIndexBudgetUsageV1({
      ...emptyIndexCounters,
      [budget]: limit + 1,
    })).toThrow(RegistryProtocolBudgetExceededError);
  });

  it.each(indexBudgetNames)('warns for %s exactly at 75 percent, not below', (budget) => {
    const threshold = Math.ceil(
      REGISTRY_PROTOCOL_BUDGETS_V1[budget] * REGISTRY_BUDGET_WARNING_RATIO,
    );
    expect(assessRegistryIndexBudgetUsageV1({
      ...emptyIndexCounters,
      [budget]: threshold,
    }).warningBudgets).toContain(budget);
    expect(assessRegistryIndexBudgetUsageV1({
      ...emptyIndexCounters,
      [budget]: threshold - 1,
    }).warningBudgets).not.toContain(budget);
  });

  it('counts available, yanked, and withdrawn history in actual Index usage', () => {
    const usage = inspectRegistryIndexBudgetsV1({
      schemaVersion: 1,
      cardManifests: [],
      packages: [{
        packageId: 'dlc:daoyuan.available_budget',
        type: 'dlc',
        availability: 'available',
        publisher: null,
        releases: [
          availableRelease('2.0.0', 'available'),
          availableRelease('1.0.0', 'yanked'),
        ],
      }, {
        packageId: 'dlc:daoyuan.withdrawn_budget',
        availability: 'withdrawn',
        releases: [{
          version: '1.0.0',
          artifact: { sha256: sha('e') },
          dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
          conflicts: {},
        }],
      }],
    }, 512);

    expect(usage).toMatchObject({
      indexBrotliBytes: 512,
      packages: 2,
      releases: 3,
      releasesPerPackage: 2,
      relationEdges: 3,
      cardManifests: 0,
    });
  });

  it.each([
    ['releases', 'previewReleases'],
    ['releaseDocumentBytes', 'previewReleaseDocumentBytes'],
    ['entries', 'previewEntries'],
  ] as const)('accepts closure %s at its cap and rejects cap + 1', (field, budget) => {
    const limit = REGISTRY_PROTOCOL_BUDGETS_V1[budget];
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
    expect(() => assessRegistryIndexBudgetUsageV1({
      ...emptyIndexCounters,
      packages: -1,
    })).toThrow(TypeError);
    expect(() => assertRegistryPreviewClosureBudgetUsageV1({
      releases: 0.5,
      releaseDocumentBytes: 0,
      entries: 0,
    })).toThrow(TypeError);
  });
});

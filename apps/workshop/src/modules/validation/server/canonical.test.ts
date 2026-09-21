import { describe, expect, it } from 'vitest';

import { decodeValidationSnapshotCore } from './canonical';

const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
const catalogHash = 'a'.repeat(64);

function selection(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    snapshotBaseRelease: { releaseId, version: '2.0.0' },
    snapshotCatalogHash: catalogHash,
    snapshotPackageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
    snapshotPackageType: 'mod',
    ...overrides,
  };
}

describe('validation snapshot core projection', () => {
  it('accepts the projected scalars for a release-backed snapshot', () => {
    expect(decodeValidationSnapshotCore(selection())).toEqual({
      baseRelease: { releaseId, version: '2.0.0' },
      catalogHash,
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
      packageType: 'mod',
    });
  });

  it('accepts a first-version snapshot with no base release', () => {
    // A `null` value and an absent key are the same thing once projected:
    // `#>` yields SQL NULL for both, so they must decode identically.
    expect(decodeValidationSnapshotCore(selection({
      snapshotBaseRelease: null,
    }))).toMatchObject({ baseRelease: null });
  });

  it.each([
    ['a base release without a version', {
      snapshotBaseRelease: { releaseId },
    }],
    ['a base release with an unexpected field', {
      snapshotBaseRelease: { releaseId, version: '2.0.0', artifact: {} },
    }],
    ['a non-uuid base release id', {
      snapshotBaseRelease: { releaseId: 'not-a-uuid', version: '2.0.0' },
    }],
    ['a foreign package id', { snapshotPackageId: 'dlc:other' }],
    ['an unknown package type', { snapshotPackageType: 'plugin' }],
    ['a short catalog hash', { snapshotCatalogHash: 'abc' }],
    ['a non-string catalog hash', { snapshotCatalogHash: 42 }],
  ])('rejects %s', (_label, overrides) => {
    expect(() => decodeValidationSnapshotCore(selection(overrides))).toThrow(
      expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }),
    );
  });
});

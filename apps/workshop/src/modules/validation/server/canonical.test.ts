import { describe, expect, it } from 'vitest';

import {
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationSnapshotIdentity,
  validationSnapshotIdentitySelection,
} from './canonical';

const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
const catalogHash = 'a'.repeat(64);
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39005';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac39006';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39007';
const sourceDraftHash = 'b'.repeat(64);

function selection(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    envelopePackageRecordId: packageRecordId,
    envelopePackageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
    envelopePackageType: 'mod',
    envelopeWorkItemId: workItemId,
    envelopeDraftId: draftId,
    envelopeRevision: 7,
    envelopeSourceDraftHash: sourceDraftHash,
    envelopeBaseRelease: { releaseId, version: '2.0.0' },
    envelopeCatalogHash: catalogHash,
    ...overrides,
  };
}

function lineage(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    packageRecordId,
    workItemId,
    draftId,
    revision: 7,
    sourceDraftHash,
    ...overrides,
  };
}

describe('validation snapshot identity projection', () => {
  it('projects every envelope identity scalar and nothing heavier', () => {
    expect(Object.keys(validationSnapshotIdentitySelection).sort()).toEqual([
      'envelopeBaseRelease',
      'envelopeCatalogHash',
      'envelopeDraftId',
      'envelopePackageId',
      'envelopePackageRecordId',
      'envelopePackageType',
      'envelopeRevision',
      'envelopeSourceDraftHash',
      'envelopeWorkItemId',
    ]);
  });

  it('decodes the projected identity', () => {
    expect(decodeValidationSnapshotIdentity(selection())).toEqual({
      packageRecordId,
      packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
      packageType: 'mod',
      workItemId,
      draftId,
      revision: 7,
      sourceDraftHash,
      baseRelease: { releaseId, version: '2.0.0' },
      catalogHash,
    });
  });

  it('accepts a first-version snapshot with no base release', () => {
    // A `null` value and an absent key are the same thing once projected:
    // `#>` yields SQL NULL for both, so they must decode identically.
    expect(decodeValidationSnapshotIdentity(selection({
      envelopeBaseRelease: null,
    }))).toMatchObject({ baseRelease: null });
  });

  it('rejects a JSON revision that is not a number', () => {
    // The projection reads `#>` rather than `#>>`: stringifying the revision
    // would turn this shape into an accepted one.
    expect(() => decodeValidationSnapshotIdentity(selection({
      envelopeRevision: '7',
    }))).toThrow(expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }));
  });

  it.each([
    ['a base release without a version', {
      envelopeBaseRelease: { releaseId },
    }],
    ['a base release with an unexpected field', {
      envelopeBaseRelease: { releaseId, version: '2.0.0', artifact: {} },
    }],
    ['a non-uuid base release id', {
      envelopeBaseRelease: { releaseId: 'not-a-uuid', version: '2.0.0' },
    }],
    ['a foreign package id', { envelopePackageId: 'dlc:other' }],
    ['an unknown package type', { envelopePackageType: 'plugin' }],
    ['a short catalog hash', { envelopeCatalogHash: 'abc' }],
    ['a non-string catalog hash', { envelopeCatalogHash: 42 }],
    ['a missing draft id', { envelopeDraftId: undefined }],
  ])('rejects %s', (_label, overrides) => {
    expect(() => decodeValidationSnapshotIdentity(selection(overrides))).toThrow(
      expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }),
    );
  });

  it('keeps the envelope copies tied to their own snapshot row', () => {
    const identity = decodeValidationSnapshotIdentity(selection());

    expect(() => assertValidationSnapshotIdentityMatchesRow(
      identity,
      lineage(),
    )).not.toThrow();
    expect(() => assertValidationSnapshotIdentityMatchesRow(identity, lineage({
      draftId: '019b1022-8a8e-7a86-96e8-3d458ac39008',
    }))).toThrow(expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }));
    expect(() => assertValidationSnapshotIdentityMatchesRow(identity, lineage({
      revision: 8,
    }))).toThrow(expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }));
  });
});

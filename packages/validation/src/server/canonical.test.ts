import { describe, expect, it } from 'vitest';

import {
  decodeValidationSnapshotIdentity,
} from './canonical';

const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
const catalogHash = 'a'.repeat(64);
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39005';
const workItemId = '019b1022-8a8e-7a86-96e8-3d458ac39006';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39007';
const sourceDraftHash = 'b'.repeat(64);

function envelopeIdentity(overrides: Readonly<Record<string, unknown>> = {}) {
  return {
    packageRecordId,
    packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
    packageType: 'mod',
    workItemId,
    draftId,
    revision: 7,
    sourceDraftHash,
    baseRelease: { releaseId, version: '2.0.0' },
    catalogHash,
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
  it('decodes the projected identity', () => {
    expect(decodeValidationSnapshotIdentity(envelopeIdentity(), lineage())).toEqual({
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
    // The projection yields null for a `null` value and for an absent key.
    expect(decodeValidationSnapshotIdentity(envelopeIdentity({
      baseRelease: null,
    }), lineage())).toMatchObject({ baseRelease: null });
  });

  it('rejects a JSON revision that is not a number', () => {
    expect(() => decodeValidationSnapshotIdentity(envelopeIdentity({
      revision: '7',
    }), lineage())).toThrow(expect.objectContaining({
      code: 'SNAPSHOT_LINEAGE_MISMATCH',
      cause: expect.objectContaining({
        issues: expect.arrayContaining([expect.objectContaining({ path: ['revision'] })]),
      }),
    }));
  });

  it.each([
    ['a base release without a version', {
      baseRelease: { releaseId },
    }],
    ['a base release with an unexpected field', {
      baseRelease: { releaseId, version: '2.0.0', artifact: {} },
    }],
    ['a non-uuid base release id', {
      baseRelease: { releaseId: 'not-a-uuid', version: '2.0.0' },
    }],
    ['a foreign package id', { packageId: 'dlc:other' }],
    ['an unknown package type', { packageType: 'plugin' }],
    ['a short catalog hash', { catalogHash: 'abc' }],
    ['a non-string catalog hash', { catalogHash: 42 }],
    ['a missing draft id', { draftId: undefined }],
  ])('rejects %s', (_label, overrides) => {
    expect(() => decodeValidationSnapshotIdentity(envelopeIdentity(overrides), lineage())).toThrow(
      expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }),
    );
  });

  it('keeps the envelope copies tied to their own snapshot row', () => {
    expect(() => decodeValidationSnapshotIdentity(envelopeIdentity(), lineage({
      draftId: '019b1022-8a8e-7a86-96e8-3d458ac39008',
    }))).toThrow(expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }));
    expect(() => decodeValidationSnapshotIdentity(envelopeIdentity(), lineage({
      revision: 8,
    }))).toThrow(expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }));
  });
});

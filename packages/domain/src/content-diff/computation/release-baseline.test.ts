import { describe, expect, it } from 'vitest';

import { submissionContentDataSchemaV1 } from '@daoyuan/domain/submission/content';
import { createReleaseBaselineTestFixture } from '@daoyuan/domain/submission/testing/validation-fixtures';

import { verifiedReleaseBaselineContent } from './release-baseline';

const { content, snapshotEnvelope, address, row } = createReleaseBaselineTestFixture();
const otherId = '019b1022-8a8e-7a86-96e8-3d458ac37903';

describe('PackageRelease-backed diff baseline', () => {
  it('verifies the original v1 snapshot bytes and then normalizes its baseline into current content', () => {
    // A v1 snapshot predates operations: its entries state none and read back as additions.
    const legacyContent = submissionContentDataSchemaV1.parse({
      ...content,
      entries: Object.fromEntries(Object.entries(content.entries).map(([entryId, { operation: _operation, ...entry }]) => [
        entryId,
        entry,
      ])),
      ordering: {
        worldbookOrder: content.ordering.worldbookOrder, regexOrder: content.ordering.regexOrder, styleOrder: content.ordering.styleOrder,
      },
    });
    const legacy = { schemaVersion: 1, data: { ...snapshotEnvelope.data, content: { schemaVersion: 1, data: legacyContent } } };
    expect(verifiedReleaseBaselineContent(row(legacy), address)).toEqual(content);
    const wrongHash = { ...row(legacy), snapshotHash: row().snapshotHash };
    expect(verifiedReleaseBaselineContent(wrongHash, address)).toBeNull();
  });

  it('returns only the strict immutable content for the exact package release', () => {
    expect(verifiedReleaseBaselineContent(row(), address)).toEqual(content);
    expect(verifiedReleaseBaselineContent(row(), { ...address, baseReleaseId: otherId })).toBeNull();
    expect(verifiedReleaseBaselineContent(row(), { ...address, packageRecordId: otherId })).toBeNull();
  });

  it('accepts same-version additions only when the raw envelope hash matches', () => {
    const additiveEnvelope = {
      ...snapshotEnvelope,
      data: { ...snapshotEnvelope.data, addedDataField: true },
      addedRootField: true,
    };

    expect(verifiedReleaseBaselineContent(row(additiveEnvelope), address)).toEqual(content);
    expect(verifiedReleaseBaselineContent({
      ...row(additiveEnvelope),
      snapshotHash: row().snapshotHash,
    }, address)).toBeNull();
  });

  it('fails closed on a future or hash-poisoned authoring snapshot', () => {
    const futureEnvelope = {
      ...snapshotEnvelope,
      schemaVersion: snapshotEnvelope.schemaVersion + 1,
    };

    expect(verifiedReleaseBaselineContent(row(futureEnvelope), address)).toBeNull();
    expect(verifiedReleaseBaselineContent({ ...row(), snapshotHash: 'f'.repeat(64) }, address)).toBeNull();
  });

  it.each([
    ['release', { releaseId: otherId }],
    ['package record', { packageRecordId: otherId }],
    ['source submission', { sourceSubmissionId: otherId }],
    ['released submission', { releaseSubmissionId: otherId }],
    ['source content hash', { sourceContentHash: 'b'.repeat(64) }],
    ['released content hash', { releaseContentHash: 'b'.repeat(64) }],
    ['package', { releasePackageId: 'dlc:daoyuan.other' }],
    ['version', { releaseVersion: '9.9.9' }],
    ['environment', { releaseEnvironment: 'production' }],
  ] as const)('has no baseline when the snapshot and its release lineage disagree on the %s', (_label, lineage) => {
    expect(verifiedReleaseBaselineContent({ ...row(), ...lineage }, address)).toBeNull();
  });

  it('has no baseline without a persisted snapshot', () => {
    expect(verifiedReleaseBaselineContent(undefined, address)).toBeNull();
  });
});

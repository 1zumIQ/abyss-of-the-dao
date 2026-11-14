import { describe, expect, it } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  packageReleaseAuthoringSnapshotCodec,
} from '@daoyuan/domain/submission/published-authoring-snapshot';
import {
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
  storedSubmissionContentDataSchema,
  submissionContentDataSchemaV1,
} from '@daoyuan/domain/submission/content';

import {
  createDrizzleWorkshopContentDiffBaselinePort,
} from '@daoyuan/review/content-diff/drizzle-baseline';

import { hashPersistedReviewEnvelope } from './canonical';
import {
  createReviewTestSnapshot,
  reviewTestIds,
} from './test-fixtures';
import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';

/** The stored form of test content: Regex/script bodies move to test resources. */
const storedReviewContent = (content: Parameters<typeof createStoredSubmissionContent>[0]) => createStoredSubmissionContent(content).content;

const releaseId = '019b1022-8a8e-7a86-96e8-3d458ac37901';
const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac37902';
const sourceContentHash = 'a'.repeat(64);

const projected = projectValidationSnapshotToSubmissionContent(
  createReviewTestSnapshot(),
);
if (!projected.success) throw new TypeError('Expected a valid baseline fixture');

const content = storedSubmissionContentDataSchema.parse({
  ...projected.data,
  assets: Object.fromEntries(Object.entries(projected.data.assets).map(
    ([assetId, asset]) => [assetId, {
      ...asset,
      source: {
        kind: 'inherited_release',
        environment: asset.source.environment,
        releaseId,
        assetId,
        blobId: asset.source.blobId,
        sha256: asset.source.sha256,
        mimeType: asset.source.mimeType,
        normalizerVersion: asset.source.normalizerVersion,
        byteLength: asset.source.byteLength,
        width: asset.source.width,
        height: asset.source.height,
      },
    }],
  )),
});
const snapshotEnvelope = packageReleaseAuthoringSnapshotCodec.encode({
  releaseId,
  packageRecordId: reviewTestIds.packageRecordId,
  packageId: content.package.id,
  version: content.package.version,
  sourceSubmissionId: submissionId,
  sourceContentHash,
  environment: 'preview',
  content: submissionContentCodec.encode(storedReviewContent(content)),
});

function row(envelope: unknown = snapshotEnvelope) {
  return {
    releaseId,
    packageRecordId: reviewTestIds.packageRecordId,
    sourceSubmissionId: submissionId,
    sourceContentHash,
    snapshotEnvelope: envelope,
    snapshotHash: hashPersistedReviewEnvelope(envelope),
    releaseSubmissionId: submissionId,
    releaseContentHash: sourceContentHash,
    releasePackageId: content.package.id,
    releaseVersion: content.package.version,
    releaseEnvironment: 'preview' as const,
  };
}

function transactionReturning(value: ReturnType<typeof row> | null) {
  return {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: async () => value === null ? [] : [value],
        }),
      }),
    }),
  } as unknown as WorkshopDatabaseTransaction;
}

describe('PackageRelease-backed review baseline', () => {
  it('verifies the original v1 snapshot bytes and then normalizes its baseline into current content', async () => {
    const legacyContent = submissionContentDataSchemaV1.parse({ ...content, ordering: {
      worldbookOrder: content.ordering.worldbookOrder, regexOrder: content.ordering.regexOrder, styleOrder: content.ordering.styleOrder,
    } });
    const legacy = { schemaVersion: 1, data: { ...snapshotEnvelope.data, content: { schemaVersion: 1, data: legacyContent } } };
    const baseline = createDrizzleWorkshopContentDiffBaselinePort();
    expect(await baseline.readBaseline(transactionReturning(row(legacy)), { packageRecordId: reviewTestIds.packageRecordId, baseReleaseId: releaseId })).toEqual(content);
    const wrongHash = { ...row(legacy), snapshotHash: hashPersistedReviewEnvelope(snapshotEnvelope) };
    expect(await baseline.readBaseline(transactionReturning(wrongHash), { packageRecordId: reviewTestIds.packageRecordId, baseReleaseId: releaseId })).toBeNull();
  });
  it('returns only the strict immutable content for the exact package release', async () => {
    const baseline = createDrizzleWorkshopContentDiffBaselinePort();
    await expect(baseline.readBaseline(transactionReturning(row()), {
      packageRecordId: reviewTestIds.packageRecordId,
      baseReleaseId: releaseId,
    })).resolves.toEqual(content);

    await expect(baseline.readBaseline(transactionReturning(row()), {
      packageRecordId: reviewTestIds.packageRecordId,
      baseReleaseId: '019b1022-8a8e-7a86-96e8-3d458ac37903',
    })).resolves.toBeNull();
  });

  it('accepts same-version additions only when the raw envelope hash matches', async () => {
    const baseline = createDrizzleWorkshopContentDiffBaselinePort();
    const additiveEnvelope = {
      ...snapshotEnvelope,
      data: { ...snapshotEnvelope.data, addedDataField: true },
      addedRootField: true,
    };

    await expect(baseline.readBaseline(transactionReturning(row(additiveEnvelope)), {
      packageRecordId: reviewTestIds.packageRecordId,
      baseReleaseId: releaseId,
    })).resolves.toEqual(content);

    await expect(baseline.readBaseline(transactionReturning({
      ...row(additiveEnvelope),
      snapshotHash: hashPersistedReviewEnvelope(snapshotEnvelope),
    }), {
      packageRecordId: reviewTestIds.packageRecordId,
      baseReleaseId: releaseId,
    })).resolves.toBeNull();
  });

  it('fails closed on a future or hash-poisoned authoring snapshot', async () => {
    const baseline = createDrizzleWorkshopContentDiffBaselinePort();
    const futureEnvelope = {
      ...snapshotEnvelope,
      schemaVersion: snapshotEnvelope.schemaVersion + 1,
    };

    await expect(baseline.readBaseline(transactionReturning(row(futureEnvelope)), {
      packageRecordId: reviewTestIds.packageRecordId,
      baseReleaseId: releaseId,
    })).resolves.toBeNull();

    await expect(baseline.readBaseline(transactionReturning({
      ...row(),
      snapshotHash: 'f'.repeat(64),
    }), {
      packageRecordId: reviewTestIds.packageRecordId,
      baseReleaseId: releaseId,
    })).resolves.toBeNull();
  });
});

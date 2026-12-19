import { describe, expect, it } from 'vitest';

import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
} from '@daoyuan/domain/resolution/contracts';
import {
  PUBLICATION_BUILD_PROFILE_V4,
  frozenPublicationPlanDataSchemaV5,
} from '@daoyuan/publication/domain/build-plan';
import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';

import {
  ApprovalCatalogIntegrityError,
  approvalCatalogOf,
  approvalCatalogReference,
  isApprovalCatalogOf,
  materializeApprovalCatalog,
} from './approval-catalog';

const hash = 'c'.repeat(64);

function cardManifest(coreVersion: string, seed: string) {
  return {
    coreVersion,
    cardManifestHash: `sha256:${seed.repeat(64)}`,
    components: [{ id: 'daoyuan.core', required: true, dependencies: {}, conflicts: {}, entries: [] }],
  };
}

const catalog = trustedCatalogSnapshotDataSchemaV2.parse({
  cardManifests: [cardManifest('5.2.0', 'd'), cardManifest('5.1.0', 'e')],
  packages: [],
});

function plan(catalogMember: Record<string, unknown>, approvalCatalogHash: string) {
  return frozenPublicationPlanDataSchemaV5.parse({
    configuration: 'configured',
    plannedReleaseId: '019b1022-8a8e-7a86-96e8-3d458ac39208',
    sourceLineage: {
      releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac39201',
      approvalDecisionId: '019b1022-8a8e-7a86-96e8-3d458ac39202',
      submissionId: '019b1022-8a8e-7a86-96e8-3d458ac39203',
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39204',
      workItemId: '019b1022-8a8e-7a86-96e8-3d458ac39205',
      snapshotId: '019b1022-8a8e-7a86-96e8-3d458ac39206',
      snapshotHash: hash,
      validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac39207',
      rulesetVersion: 'approval-catalog-test-v1',
      reportHash: hash,
      contentHash: hash,
      packageId: `mod:pub_v1_${'b'.repeat(32)}.approval`,
      version: '1.0.0',
      baseReleaseId: null,
    },
    environment: 'preview',
    trustDomain: 'preview',
    keyId: 'workshop-preview-approval-test',
    buildProfile: PUBLICATION_BUILD_PROFILE_V4,
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: 'https://workshop-approval.example',
    ...catalogMember,
    approvalCatalogHash,
    frozenAt: '2026-07-19T00:00:00.000Z',
  });
}

describe('approval catalog references', () => {
  const split = approvalCatalogReference(catalog);

  it('names each CardManifest by its stored envelope hash and keeps the catalog hash', () => {
    expect(split.approvalCatalogHash)
      .toBe(canonicalJsonIdentity(trustedCatalogSnapshotCodec.encode(catalog)).sha256);
    expect(split.reference.cardManifestHashes).toEqual(split.cardManifests.map(({ manifestHash }) => manifestHash));
    for (const row of split.cardManifests) {
      expect(canonicalJsonIdentity(row.manifestEnvelope).sha256).toBe(row.manifestHash);
    }
    expect(materializeApprovalCatalog(split.reference, split.approvalCatalogHash, split.cardManifests))
      .toEqual(catalog);
  });

  it.each([
    ['a missing CardManifest', () => split.cardManifests.slice(1), split.approvalCatalogHash],
    ['a CardManifest changed under its hash', () => split.cardManifests.map((row, index) => index === 0
      ? { ...row, manifestEnvelope: { schemaVersion: 1, data: cardManifest('5.2.0', 'f') } }
      : row), split.approvalCatalogHash],
    ['another catalog hash', () => split.cardManifests, '0'.repeat(64)],
  ])('refuses %s', (_case, rows, expectedHash) => {
    expect(() => materializeApprovalCatalog(split.reference, expectedHash, rows()))
      .toThrow(ApprovalCatalogIntegrityError);
  });

  it('reads a referenced catalog from rows once, then from verified CardManifests', () => {
    const referencing = plan({ approvalCatalogReference: split.reference }, split.approvalCatalogHash);
    const materialized = approvalCatalogOf(referencing, split.cardManifests);
    expect(materialized).toEqual(catalog);
    expect(approvalCatalogOf(referencing, [])).toEqual(catalog);
    expect(isApprovalCatalogOf(referencing, materialized)).toBe(true);
    expect(isApprovalCatalogOf(referencing, { ...catalog, cardManifests: catalog.cardManifests.slice(1) }))
      .toBe(false);
  });

  it('reads an embedded catalog without CardManifest rows', () => {
    const envelope = trustedCatalogSnapshotCodec.encode(catalog);
    const embedding = plan({ approvalCatalog: envelope }, split.approvalCatalogHash);
    expect(approvalCatalogOf(embedding, [])).toEqual(catalog);
    expect(isApprovalCatalogOf(embedding, structuredClone(catalog))).toBe(true);
  });
});

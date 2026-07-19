import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from '@jest/globals';

import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
} from '@/modules/dymod/domain';
import {
  createDymodTestBuild,
  createDymodTestWorldbook,
  dymodTestEntryId,
  dymodTestPackageRecordId,
  dymodTestSigningKeyId,
} from '@/modules/dymod/server';
import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV1,
} from '@/modules/resolution/domain';
import {
  submissionContentCodec,
  submissionContentDataSchemaV1,
} from '@/modules/validation/domain';

import type { FrozenPublicationPlanV2 } from '@/modules/publication/domain';
import {
  buildPublicationArtifact,
  PublicationArtifactInputError,
} from './artifact-builder';

const hash = (value: unknown) => createHash('sha256')
  .update(requireCanonicalJson(value), 'utf8')
  .digest('hex');

function fixture() {
  const dymod = createDymodTestBuild();
  const content = submissionContentDataSchemaV1.parse({
    package: dymod.packageIdentity,
    summary: 'Snow package',
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    entries: {
      [dymodTestEntryId]: {
        type: 'worldbook',
        content: createDymodTestWorldbook(),
      },
    },
    ordering: {
      worldbookOrder: [dymodTestEntryId],
      regexOrder: [],
      styleOrder: [],
    },
    readme: null,
    styles: {},
    assets: {},
  });
  const catalog = dymod.options.verificationContext.trustedCatalog;
  const buildPlan: FrozenPublicationPlanV2 = {
    configuration: 'configured',
    plannedReleaseId: '01890d57-02d8-7cc1-98a1-123456789ab7',
    sourceLineage: {
      releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789ab1',
      approvalDecisionId: '01890d57-02d8-7cc1-98a1-123456789ab2',
      submissionId: '01890d57-02d8-7cc1-98a1-123456789ab3',
      packageRecordId: dymodTestPackageRecordId,
      workItemId: '01890d57-02d8-7cc1-98a1-123456789ab4',
      snapshotId: '01890d57-02d8-7cc1-98a1-123456789ab5',
      snapshotHash: '1'.repeat(64),
      validationRunId: '01890d57-02d8-7cc1-98a1-123456789ab6',
      rulesetVersion: 'workshop-validation-v1',
      rulesetManifestHash: '2'.repeat(64),
      reportHash: '3'.repeat(64),
      contentHash: hash(submissionContentCodec.encode(content)),
      packageId: dymod.packageIdentity.id,
      version: dymod.packageIdentity.version,
      baseReleaseId: null,
    },
    environment: 'preview',
    trustDomain: 'preview',
    keyId: dymodTestSigningKeyId,
    buildProfile: {
      contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
      archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
    },
    publicStoreIdentity: 'workshop-preview-blob-public',
    publicOrigin: dymod.options.verificationContext.publicBlobOrigin,
    approvalCatalog: trustedCatalogSnapshotCodec.encode(catalog),
    approvalCatalogHash: hash(trustedCatalogSnapshotCodec.encode(catalog)),
    frozenAt: '2026-07-19T00:00:00.000Z',
  };
  return {
    buildPlan,
    submissionContent: content,
    trustedCatalog: catalog,
    assets: [],
    verificationContext: dymod.options.verificationContext,
    manifestSigner: dymod.options.manifestSigner,
    signatureVerifier: dymod.options.signatureVerifier,
  };
}

describe('publication artifact builder', () => {
  it('deterministically compiles, signs, and hostile-reader verifies an artifact', async () => {
    const input = fixture();
    const first = await buildPublicationArtifact(input);
    const second = await buildPublicationArtifact(input);

    expect(first.artifactSha256).toBe(second.artifactSha256);
    expect(first.artifactBytes).toEqual(second.artifactBytes);
    expect(first.artifactByteLength).toBe(first.artifactBytes.byteLength);
    expect(first.manifestSha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(first.manifest.signature.keyId).toBe(dymodTestSigningKeyId);
  });

  it('fails before build when frozen content identity drifts', async () => {
    const input = fixture();
    await expect(buildPublicationArtifact({
      ...input,
      buildPlan: {
        ...input.buildPlan,
        sourceLineage: {
          ...input.buildPlan.sourceLineage,
          contentHash: 'f'.repeat(64),
        },
      },
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });

  it('fails before build when the caller substitutes a catalog for the frozen approval', async () => {
    const input = fixture();
    const [manifest, ...remainingManifests] = input.trustedCatalog.cardManifests;
    expect(manifest).toBeDefined();
    const driftedCatalog = trustedCatalogSnapshotDataSchemaV1.parse({
      ...input.trustedCatalog,
      cardManifests: [{
        ...manifest!,
        cardManifestHash: `sha256:${'f'.repeat(64)}`,
      }, ...remainingManifests],
    });

    await expect(buildPublicationArtifact({
      ...input,
      trustedCatalog: driftedCatalog,
      verificationContext: {
        ...input.verificationContext,
        trustedCatalog: driftedCatalog,
      },
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });

  it('fails before build when the frozen approval catalog hash is poisoned', async () => {
    const input = fixture();
    await expect(buildPublicationArtifact({
      ...input,
      buildPlan: {
        ...input.buildPlan,
        approvalCatalogHash: 'f'.repeat(64),
      },
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });
});

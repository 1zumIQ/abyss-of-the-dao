import { describe, expect, it } from 'vitest';

import { WORKSHOP_COVER_ASSET_PATH } from '@/modules/assets/domain';
import {
  dymodTestSigningKeyId,
} from '@/modules/dymod/server';
import { trustedCatalogSnapshotDataSchemaV2 } from '@/modules/resolution/domain';
import { publicationBuildPlanCodec } from '@/modules/publication/domain';
import {
  buildPublicationArtifact,
  PublicationArtifactInputError,
} from './artifact-builder';
import {
  createCoverOnlyPublicationArtifactTestFixture,
  createPublicationArtifactTestFixture,
  hashPublicationArtifactTestValue as hash,
  publicationArtifactTestCoverAssetId as coverAssetId,
  publicationArtifactTestCoverSha256 as coverSha256,
  publicationArtifactTestPayloadBytes as payloadBytes,
  verifiedPublicationArtifactTestBuildPlan as verifiedBuildPlan,
} from './artifact-test-fixtures';

const fixture = createPublicationArtifactTestFixture;
const coverOnlyFixture = createCoverOnlyPublicationArtifactTestFixture;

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

  it('builds and hostile-reader verifies a package with only an explicit cover', async () => {
    const built = await buildPublicationArtifact(coverOnlyFixture());

    expect(built.manifest.payload.assets[coverAssetId]).toMatchObject({
      path: WORKSHOP_COVER_ASSET_PATH,
      blobId: `sha256:${coverSha256}`,
    });
  });

  it('uses verified raw plan, catalog, and content identities before stripping additions', async () => {
    const input = fixture();
    const contentEnvelope = {
      ...input.submissionContent.envelope,
      additiveRoot: 'future-content-root',
      data: {
        ...input.submissionContent.envelope.data,
        additiveData: { capability: 'future-content-reader' },
      },
    };
    const approvalCatalog = {
      ...input.buildPlan.data.approvalCatalog,
      additiveRoot: 'future-catalog-root',
      data: {
        ...input.buildPlan.data.approvalCatalog.data,
        additiveData: { capability: 'future-catalog-reader' },
      },
    };
    const buildPlanData = {
      ...input.buildPlan.data,
      sourceLineage: {
        ...input.buildPlan.data.sourceLineage,
        contentHash: hash(contentEnvelope),
      },
      approvalCatalogHash: hash(approvalCatalog),
    };
    const normalizedPlanEnvelope = publicationBuildPlanCodec.encode(buildPlanData);
    const buildPlanEnvelope = {
      ...normalizedPlanEnvelope,
      additiveRoot: 'future-plan-root',
      data: {
        ...normalizedPlanEnvelope.data,
        approvalCatalog,
        additiveData: { capability: 'future-plan-reader' },
      },
    };

    await expect(buildPublicationArtifact({
      ...input,
      buildPlan: {
        data: buildPlanData,
        envelope: buildPlanEnvelope,
        hash: hash(buildPlanEnvelope),
      },
      submissionContent: {
        data: input.submissionContent.data,
        envelope: contentEnvelope,
        hash: hash(contentEnvelope),
        payloadBytes: payloadBytes(contentEnvelope),
      },
    })).resolves.toEqual(expect.objectContaining({
      artifactSha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
    }));
  });

  it('fails before build when frozen content identity drifts', async () => {
    const input = fixture();
    await expect(buildPublicationArtifact({
      ...input,
      buildPlan: verifiedBuildPlan({
        ...input.buildPlan.data,
        sourceLineage: {
          ...input.buildPlan.data.sourceLineage,
          contentHash: 'f'.repeat(64),
        },
      }),
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });

  it('fails before build when the caller substitutes a catalog for the frozen approval', async () => {
    const input = fixture();
    const [manifest, ...remainingManifests] = input.trustedCatalog.cardManifests;
    expect(manifest).toBeDefined();
    const driftedCatalog = trustedCatalogSnapshotDataSchemaV2.parse({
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
      buildPlan: verifiedBuildPlan({
        ...input.buildPlan.data,
        approvalCatalogHash: 'f'.repeat(64),
      }),
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });
});

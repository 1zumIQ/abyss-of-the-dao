import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { DYMOD_MAX_README_BYTES } from '@daoyuan/domain/dymod/build-profile';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { dymodTestPackageRecordId, dymodTestSigningKeyId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { trustedCatalogSnapshotDataSchemaV2 } from '@daoyuan/domain/resolution/contracts';
import {
  submissionContentCodec,
  submissionContentDataSchemaV1,
  submissionContentDataSchemaV2,
} from '@daoyuan/domain/submission/content';
import {
  publicationBuildPlanCodec,
  publicationBuildPlanEnvelopeSchemaV1,
  PUBLICATION_BUILD_PROFILE_V1,
  PUBLICATION_BUILD_PROFILE_V2,
  PUBLICATION_BUILD_PROFILE_V3,
  PUBLICATION_BUILD_PROFILE_V4,
  type FrozenPublicationPlan,
} from '@daoyuan/publication/domain/build-plan';
import {
  publicationBuildCodec,
} from '@daoyuan/publication/domain';
import {
  releaseAssetPathname,
} from '@daoyuan/publication/domain/shared';
import type {
  WorkshopBlobPlatformPort,
  WorkshopBlobStorePort,
} from '@daoyuan/blob/workshop';
import { buildPrivateImageBlobPathname } from '@daoyuan/blob/workshop';
import {
  buildPublicationArtifact,
  PublicationArtifactInputError,
} from './artifact-builder';
import {
  createCoverOnlyPublicationArtifactTestFixture,
  createPublicationArtifactTestFixture,
  createScriptPublicationArtifactTestFixture,
  hashPublicationArtifactTestValue as hash,
  publicationArtifactTestCoverAssetId as coverAssetId,
  publicationArtifactTestCoverSha256 as coverSha256,
  publicationArtifactTestPayloadBytes as payloadBytes,
  verifiedPublicationArtifactTestBuildPlan as verifiedBuildPlan,
} from '@daoyuan/publication/testing/artifact-fixtures';
import type {
  PublicationFence,
  PublicationPlanningRead,
  WorkshopPublicationPersistence,
} from './persistence';
import { createWorkshopPublicationStepService } from './service';

const fixture = createPublicationArtifactTestFixture;
const coverOnlyFixture = createCoverOnlyPublicationArtifactTestFixture;

function compiledOverBudgetFixture() {
  const input = coverOnlyFixture();
  const reference = '[cover](./assets/cover.webp)';
  const sourceHeadroomBytes = 64;
  const readme = `${'x'.repeat(
    DYMOD_MAX_README_BYTES
      - sourceHeadroomBytes
      - reference.length,
  )}${reference}`;
  const contentData = { ...input.submissionContent.data, readme };
  const contentEnvelope = submissionContentCodec.encode(contentData);
  const contentHash = hash(contentEnvelope);
  return {
    ...input,
    buildPlan: verifiedBuildPlan({
      ...input.buildPlan.data,
      sourceLineage: {
        ...input.buildPlan.data.sourceLineage,
        contentHash,
      },
    }),
    submissionContent: {
      data: contentData,
      envelope: contentEnvelope,
      hash: contentHash,
      payloadBytes: payloadBytes(contentEnvelope),
    },
  };
}

function prewritePlanningRead(
  input: ReturnType<typeof coverOnlyFixture>,
): PublicationPlanningRead {
  const asset = input.assets[0];
  if (!asset) throw new Error('Expected planned asset fixture');
  const owner = input.buildPlan.data.sourceLineage;
  return {
    buildPlan: input.buildPlan,
    submissionContent: input.submissionContent,
    trustedCatalog: input.trustedCatalog,
    assets: [{
      assetId: asset.assetId,
      sourceKind: 'draft_private',
      environment: 'preview',
      access: 'private',
      pathname: buildPrivateImageBlobPathname({
        packageRecordId: owner.packageRecordId,
        draftId: '019b1022-8a8e-7a86-96e8-3d458ac37204',
        privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37205',
        sha256: asset.metadata.sha256,
      }),
      etag: 'source-etag',
      metadata: asset.metadata,
    }],
  };
}

/** Plan v1 froze compiler profile v1 and catalog v1 over SubmissionContent v1 or v2. */
function legacyFixture(version: 1 | 2) {
  const input = fixture();
  const { openingPresets, ordering, ...source } = input.submissionContent.data;
  const { openingPresetOrder, scriptOrder, ...historicalOrdering } = ordering;
  void scriptOrder;
  const envelope = version === 1
    ? { schemaVersion: 1 as const, data: submissionContentDataSchemaV1.parse({ ...source, ordering: historicalOrdering }) }
    : {
        schemaVersion: 2 as const,
        data: submissionContentDataSchemaV2.parse({ ...source, openingPresets, ordering: { ...historicalOrdering, openingPresetOrder } }),
      };
  const contentHash = hash(envelope);
  const approvalCatalog = { schemaVersion: 1 as const, data: input.trustedCatalog };
  const planEnvelope = publicationBuildPlanEnvelopeSchemaV1.parse({
    schemaVersion: 1,
    data: {
      ...input.buildPlan.data,
      buildProfile: PUBLICATION_BUILD_PROFILE_V1,
      approvalCatalog,
      approvalCatalogHash: hash(approvalCatalog),
      sourceLineage: { ...input.buildPlan.data.sourceLineage, contentHash },
    },
  });
  return {
    ...input,
    buildPlan: { data: planEnvelope.data, envelope: planEnvelope, hash: hash(planEnvelope) },
    submissionContent: { data: submissionContentCodec.decode(envelope).data, envelope, hash: contentHash, payloadBytes: payloadBytes(envelope) },
  };
}

function sealedBuildFixture(
  input: Readonly<{
    buildPlan: Readonly<{
      envelope: Parameters<typeof publicationBuildCodec.encode>[0]['buildPlan'];
      hash: string;
      data: FrozenPublicationPlan;
    }>;
    assets: readonly unknown[];
  }>,
  built: Awaited<ReturnType<typeof buildPublicationArtifact>>,
) {
  const envelope = publicationBuildCodec.encode({
    buildId: '019b1022-8a8e-7a86-96e8-3d458ac37222',
    releasePublicationId: input.buildPlan.data.sourceLineage.releasePublicationId,
    buildPlan: input.buildPlan.envelope,
    buildPlanHash: input.buildPlan.hash,
    buildProfileHash: hash(input.buildPlan.data.buildProfile),
    objectInventoryHash: '7'.repeat(64),
    artifactObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37223',
    assetObjectIds: input.assets.map((_, index) => `019b1022-8a8e-7a86-96e8-3d458ac372${(0x30 + index).toString(16)}`),
    signedManifest: {
      manifest: built.manifest, sha256: built.manifestSha256, byteLength: built.manifestByteLength,
      signature: { algorithm: 'Ed25519', keyId: built.manifest.signature.keyId, trustDomain: 'preview' },
    },
    artifact: { sha256: built.artifactSha256, byteLength: built.artifactByteLength },
    verification: 'hostile_reader_verified', builtAt: '2026-08-20T00:00:00.000Z',
  });
  return { data: envelope.data, envelope, hash: hash(envelope) };
}

async function unexpectedImageVerification(): Promise<never> {
  throw new Error('Unexpected image verification');
}

describe('publication artifact builder', () => {
  it.each([1, 2] as const)('uses original source envelope v%i for unsealed historical plans', async (version) => {
    const built = await buildPublicationArtifact(legacyFixture(version));
    expect(built.manifest.schemaVersion).toBe(version);
  });

  it.each([1, 2] as const)('replays sealed legacy-profile manifest v%i without accessing a signer', async (version) => {
    const input = legacyFixture(version);
    const original = await buildPublicationArtifact(input);
    const replay = await buildPublicationArtifact({
      ...input,
      sealedBuild: sealedBuildFixture(input, original),
      get manifestSigner(): never { throw new Error('Sealed replay must not resolve a private key'); },
    });
    expect(replay.artifactBytes).toEqual(original.artifactBytes);
    expect(replay.manifest).toEqual(original.manifest);
    expect(replay.manifestSha256).toBe(original.manifestSha256);
  });

  it('lets an already sealed v2 manifest override historical v1 source selection', async () => {
    const input = legacyFixture(1);
    const builtV2 = await buildPublicationArtifact(legacyFixture(2));
    expect(builtV2.manifest.schemaVersion).toBe(2);
    const replay = await buildPublicationArtifact({ ...input, sealedBuild: sealedBuildFixture(input, builtV2) });
    expect(replay.artifactBytes).toEqual(builtV2.artifactBytes);
  });

  it('compiles entry-content 1 identically under every profile that emits Manifest v2', async () => {
    const input = legacyFixture(1);
    const current = await buildPublicationArtifact(fixture());
    // Profile v4 emits Manifest v2 for an image-free entry-content 1 release, as profile v1 did.
    expect(input.buildPlan.data.buildProfile.contentCompiler.schemaVersion).toBe(1);
    expect(current.manifest.schemaVersion).toBe(2);
    const replayed = await buildPublicationArtifact({ ...input, sealedBuild: sealedBuildFixture(input, current) });
    expect(replayed.manifest).toEqual(current.manifest);
    expect(replayed.artifactSha256).toBe(current.artifactSha256);
  });

  it.each([
    ['v2', PUBLICATION_BUILD_PROFILE_V2, 2],
    ['v3', PUBLICATION_BUILD_PROFILE_V3, 2],
    ['v4', PUBLICATION_BUILD_PROFILE_V4, 2],
  ] as const)('writes the lowest manifest version of later profile %s over a v1 source envelope', async (_name, buildProfile, manifestVersion) => {
    const input = legacyFixture(1);
    const buildPlan = verifiedBuildPlan({ ...input.buildPlan.data, buildProfile });
    const built = await buildPublicationArtifact({ ...input, buildPlan });
    expect(built.manifest.schemaVersion).toBe(manifestVersion);
    expect(buildPlan.envelope.schemaVersion).toBe(4);
  });

  it('publishes profile v4 images at their package-shared key and signs Manifest v4', async () => {
    const input = coverOnlyFixture();
    expect(input.buildPlan.data.buildProfile.contentCompiler.schemaVersion).toBe(4);
    const sharedPathname = `packages/${dymodTestPackageRecordId}/assets/${coverSha256}.webp`;
    expect(input.assets.map(({ pathname }) => pathname)).toEqual([sharedPathname]);
    const built = await buildPublicationArtifact(input);
    expect(built.manifest.schemaVersion).toBe(4);
    expect(built.manifest.payload.blobs.map(({ url }) => url)).toEqual([
      `${input.buildPlan.data.publicOrigin}/packages/${dymodTestPackageRecordId}/assets/${coverSha256}.webp`,
    ]);
  });

  it.each([
    ['entry-content 1', fixture, 2],
    ['entry-content 2', createScriptPublicationArtifactTestFixture, 3],
  ] as const)('down-levels an image-free profile v4 release with %s to the Manifest it needs', async (_name, create, manifestVersion) => {
    const input = create();
    expect(input.buildPlan.data.buildProfile.contentCompiler.schemaVersion).toBe(4);
    const built = await buildPublicationArtifact(input);
    expect(built.manifest.schemaVersion).toBe(manifestVersion);
    expect(built.manifest.payload.blobs).toEqual([]);
  });

  it('keeps release-keyed images and Manifest at most v3 under a profile v3 plan', async () => {
    const input = coverOnlyFixture('profile-v3');
    const releasePathname = `packages/${dymodTestPackageRecordId}/releases/${
      input.buildPlan.data.sourceLineage.version
    }/assets/${coverSha256}.webp`;
    expect(input.assets.map(({ pathname }) => pathname)).toEqual([releasePathname]);
    const built = await buildPublicationArtifact(input);
    expect(built.manifest.schemaVersion).toBeLessThanOrEqual(3);
    expect(built.manifest.payload.blobs.map(({ url }) => url)).toEqual([
      `${input.buildPlan.data.publicOrigin}/${releasePathname}`,
    ]);
    const scripted = await buildPublicationArtifact(createScriptPublicationArtifactTestFixture('profile-v3'));
    expect(scripted.manifest.schemaVersion).toBe(3);
  });

  it.each([
    ['profile v4', 'current', 1],
    ['profile v3', 'profile-v3', 2],
  ] as const)('rejects a planned image pathname outside the %s layout', async (_name, profile, pathnameVersion) => {
    const input = coverOnlyFixture(profile);
    const asset = input.assets[0];
    if (!asset) throw new Error('Expected planned asset fixture');
    await expect(buildPublicationArtifact({
      ...input,
      assets: [{
        ...asset,
        pathname: releaseAssetPathname(
          pathnameVersion,
          dymodTestPackageRecordId,
          input.buildPlan.data.sourceLineage.version,
          coverSha256,
        ),
      }],
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });

  it.each([
    ['a current Manifest v4 build', 'current'],
    ['a historical profile v3 build', 'profile-v3'],
  ] as const)('replays %s with images to its recorded bytes without a signer', async (_name, profile) => {
    const input = coverOnlyFixture(profile);
    const original = await buildPublicationArtifact(input);
    const replay = await buildPublicationArtifact({
      ...input,
      sealedBuild: sealedBuildFixture(input, original),
      get manifestSigner(): never { throw new Error('Sealed replay must not resolve a private key'); },
    });
    expect(replay.artifactBytes).toEqual(original.artifactBytes);
    expect(replay.manifest).toEqual(original.manifest);
    expect(replay.manifestSha256).toBe(original.manifestSha256);
  });

  it('rejects sealed artifact identity drift before accessing a signer', async () => {
    const input = legacyFixture(1);
    const original = await buildPublicationArtifact(input);
    const sealed = sealedBuildFixture(input, original);
    const envelope = { ...sealed.envelope, data: { ...sealed.data, artifact: { ...sealed.data.artifact, sha256: 'f'.repeat(64) } } };
    await expect(buildPublicationArtifact({
      ...input,
      sealedBuild: { data: envelope.data, envelope, hash: hash(envelope) },
      get manifestSigner(): never { throw new Error('Unexpected signer'); },
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });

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

  it('publishes a long reference-dense entry with every reference resolved', async () => {
    const input = coverOnlyFixture();
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-00000000a000';
    const references = 4_000;
    const contentData = {
      ...input.submissionContent.data,
      entries: {
        [entryId]: {
          type: 'worldbook' as const,
          content: {
            displayName: 'Dense entry',
            worldbook: {
              ...createDymodTestWorldbook(),
              content: `![cover](${WORKSHOP_DYMOD_COVER_ASSET_PATH})\n`.repeat(references),
            },
            images: [],
          },
        },
      },
      ordering: { ...input.submissionContent.data.ordering, worldbookOrder: [entryId] },
    };
    const contentEnvelope = submissionContentCodec.encode(contentData);
    const contentHash = hash(contentEnvelope);

    const built = await buildPublicationArtifact({
      ...input,
      buildPlan: verifiedBuildPlan({
        ...input.buildPlan.data,
        sourceLineage: { ...input.buildPlan.data.sourceLineage, contentHash },
      }),
      submissionContent: {
        data: contentData,
        envelope: contentEnvelope,
        hash: contentHash,
        payloadBytes: payloadBytes(contentEnvelope),
      },
    });

    const artifactText = Buffer.from(built.artifactBytes).toString('utf8');
    expect(artifactText.split(`.webp)\\n`).length - 1).toBe(references);
    expect(artifactText).not.toContain(`](${WORKSHOP_DYMOD_COVER_ASSET_PATH})`);
  });

  it('builds from planned cover metadata and pathname without provider evidence', async () => {
    const built = await buildPublicationArtifact(coverOnlyFixture());

    expect(built.manifest.payload.assets[coverAssetId]).toMatchObject({
      path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
      blobId: `sha256:${coverSha256}`,
    });
  });

  it('rejects planned blur metadata that drifted from the frozen Submission', async () => {
    const input = coverOnlyFixture();
    const asset = input.assets[0];
    if (!asset) throw new Error('Expected planned asset fixture');

    await expect(buildPublicationArtifact({
      ...input,
      assets: [{
        ...asset,
        metadata: {
          ...asset.metadata,
          blurDataURL: 'data:image/webp;base64,AAAB',
        },
      }],
    })).rejects.toBeInstanceOf(PublicationArtifactInputError);
  });

  it('rejects source-budget content when canonical URL expansion exceeds compiled limits', async () => {
    const input = compiledOverBudgetFixture();
    expect(new TextEncoder().encode(input.submissionContent.data.readme ?? '').byteLength)
      .toBeLessThan(DYMOD_MAX_README_BYTES);

    await expect(buildPublicationArtifact(input)).rejects.toEqual(expect.objectContaining({
      name: 'DymodContentCompilerError',
      code: 'CONTENT_LIMIT_EXCEEDED',
    }));
  });

  it('performs no public or private PUT when the production artifact build exceeds compiled limits', async () => {
    const input = compiledOverBudgetFixture();
    const asset = input.assets[0];
    if (!asset) throw new Error('Expected planned asset fixture');
    const owner = {
      packageRecordId: input.buildPlan.data.sourceLineage.packageRecordId,
      packageId: input.buildPlan.data.sourceLineage.packageId,
      version: input.buildPlan.data.sourceLineage.version,
    };
    const fence: PublicationFence = {
      releasePublicationId: input.buildPlan.data.sourceLineage.releasePublicationId,
      attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37203',
          workflowRunId: 'artifact-prewrite-side-effect-test',
    };
    const read: PublicationPlanningRead = {
      buildPlan: input.buildPlan,
      submissionContent: input.submissionContent,
      trustedCatalog: input.trustedCatalog,
      assets: [{
        assetId: asset.assetId,
        sourceKind: 'draft_private',
        environment: 'preview',
        access: 'private',
        pathname: buildPrivateImageBlobPathname({
          packageRecordId: owner.packageRecordId,
          draftId: '019b1022-8a8e-7a86-96e8-3d458ac37204',
          privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37205',
          sha256: asset.metadata.sha256,
        }),
        etag: 'source-etag',
        metadata: asset.metadata,
      }],
    };
    const putPublic = vi.fn<WorkshopBlobStorePort<'public'>['put']>();
    const putPrivate = vi.fn<WorkshopBlobStorePort<'private'>['put']>();
    const unsupported = async (): Promise<never> => {
      throw new Error('Unexpected publication operation');
    };
    const publicStore = {
      access: 'public',
      get: unsupported,
      head: unsupported,
      put: putPublic,
      delete: unsupported,
    } satisfies WorkshopBlobStorePort<'public'>;
    const privateStore = {
      access: 'private',
      get: unsupported,
      head: unsupported,
      put: putPrivate,
      delete: unsupported,
    } satisfies WorkshopBlobPlatformPort['privateStore'];
    const transaction = Object.freeze({ test: 'artifact-prewrite' });
    const persistence = {
      assertCurrentAttempt: async () => ({ ok: true as const, value: undefined }),
      readSealedBuild: async () => ({ ok: true as const, value: null }),
      readPlanning: async () => ({ ok: true as const, value: read }),
    } as unknown as WorkshopPublicationPersistence<typeof transaction>;
    const service = createWorkshopPublicationStepService({
      persistence,
      verifyImage: unexpectedImageVerification,
      runTransaction: async (operation) => operation(transaction),
      blobPlatform: { environment: 'preview', publicStore, privateStore },
      crypto: {
        resolve: () => ({
          manifestSigner: input.manifestSigner,
          signatureVerifier: input.signatureVerifier,
        }),
      },
    });

    await expect(service.buildAndPublishArtifact(fence)).rejects.toEqual(
      expect.objectContaining({ code: 'CONTENT_LIMIT_EXCEEDED' }),
    );
    expect(putPublic).not.toHaveBeenCalled();
    expect(putPrivate).not.toHaveBeenCalled();
  });

  it('performs no Blob PUT when the complete build cannot be sealed', async () => {
    const input = coverOnlyFixture();
    const read = prewritePlanningRead(input);
    const timestamp = '2026-08-20T00:00:00.000Z';
    const fence: PublicationFence = {
      releasePublicationId: input.buildPlan.data.sourceLineage.releasePublicationId,
      attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37213',
          workflowRunId: 'artifact-seal-side-effect-test',
    };
    const putPublic = vi.fn<WorkshopBlobStorePort<'public'>['put']>();
    const putPrivate = vi.fn<WorkshopBlobStorePort<'private'>['put']>();
    const unsupported = async (): Promise<never> => {
      throw new Error('Unexpected publication operation');
    };
    const persistence = {
      assertCurrentAttempt: async () => ({ ok: true as const, value: undefined }),
      readSealedBuild: async () => ({ ok: true as const, value: null }),
      readPlanning: async () => ({ ok: true as const, value: read }),
      readStatementTimestamp: async () => timestamp,
      sealBuild: async () => ({ ok: false as const, code: 'object_conflict' as const }),
    } as unknown as WorkshopPublicationPersistence<Readonly<{ test: string }>>;
    const service = createWorkshopPublicationStepService({
      persistence,
      verifyImage: unexpectedImageVerification,
      runTransaction: async (operation) => operation({ test: 'artifact-seal' }),
      blobPlatform: {
        environment: 'preview',
        publicStore: {
          access: 'public', get: unsupported, head: unsupported,
          put: putPublic, delete: unsupported,
        },
        privateStore: {
          access: 'private', get: unsupported, head: unsupported,
          put: putPrivate, delete: unsupported,
        },
      },
      crypto: {
        resolve: () => ({
          manifestSigner: input.manifestSigner,
          signatureVerifier: input.signatureVerifier,
        }),
      },
    });

    await expect(service.buildAndPublishArtifact(fence)).rejects.toMatchObject({
      code: 'PUBLICATION_OBJECT_IDENTITY_CONFLICT',
      failure: { retryable: false },
    });
    expect(putPublic).not.toHaveBeenCalled();
    expect(putPrivate).not.toHaveBeenCalled();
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
});

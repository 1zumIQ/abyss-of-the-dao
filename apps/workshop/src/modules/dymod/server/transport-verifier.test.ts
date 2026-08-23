import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

import { createHash } from 'node:crypto';

import {
  formatWorkshopManagedEntryMarkerV1,
  workshopTavernApplyPlanSchemaV1,
  type WorkshopTavernApplyPlanV1,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/catalog/embed/protocol/workshop-tavern';
import {
  createWorkshopDymodTransportVerifier,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/catalog/embed/protocol/workshop-dymod/release-root-policy';
import {
  projectWorkshopDymodWorldbookToTavernV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import {
  workshopReleaseDocumentPersistedSchema,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocument,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildDymodArchive } from './archive-builder';
import {
  createDymodTestBuild,
  createDymodTestWorldbook,
  dymodTestEntryId,
  dymodTestSigningKeyId,
} from './archive-test-fixtures';

const indexSha256 = 'c'.repeat(64);
const rawPublicKey =
  '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo';
const encoder = new TextEncoder();

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function canonicalBytes(value: unknown): Uint8Array {
  return encoder.encode(requireCanonicalJson(value));
}

function registry(
  trustDomain: 'production' | 'preview' = 'preview',
): WorkshopDymodPublicKeyRegistryEnvelopeV1 {
  return {
    schemaVersion: 1,
    data: {
      trustDomain,
      keys: {
        [dymodTestSigningKeyId]: {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: rawPublicKey,
        },
      },
    },
  };
}

type VerifierFixture = Readonly<{
  plan: WorkshopTavernApplyPlanV1;
  transfer: WorkshopTavernArtifactTransferV1;
  releaseDocument: WorkshopReleaseDocument;
}>;

async function createVerifierFixture(
  assetCount = 0,
  kind: 'worldbook' | 'character' = 'worldbook',
  assetUsage: 'content' | 'package-cover' = 'content',
): Promise<VerifierFixture> {
  const source = createDymodTestBuild({ assetCount });
  const sourceAssets = Object.fromEntries(Object.entries(
    source.input.manifestPayloadSource.assets,
  ).map(([assetId, asset], index) => [assetId, {
    ...asset,
    path: assetUsage === 'package-cover' && index === 0
      ? WORKSHOP_DYMOD_COVER_ASSET_PATH
      : asset.path,
  }]));
  const imageAssetIds = Object.keys(sourceAssets);
  const blobs = new Map(source.input.manifestPayloadSource.blobs.map((blob) => [
    blob.blobId,
    blob,
  ]));
  const images = assetUsage === 'package-cover' ? [] : imageAssetIds.map((assetId, index) => {
    const asset = sourceAssets[assetId];
    const blob = asset === undefined ? undefined : blobs.get(asset.blobId);
    if (!blob) throw new TypeError('Fixture image Blob is unavailable');
    return {
      url: blob.url,
      theme: index === 0 ? 'default' : `winter-${index}`,
      tags: index === 0 ? ['snow'] : ['snow', 'winter'],
      ...(index === 0 ? {} : { comment: `Winter image ${index}` }),
    };
  });
  const entityContent = {
    displayName: kind === 'character' ? 'Snow Character' : 'Snow Worldbook',
    worldbook: createDymodTestWorldbook(),
    images,
  };
  const entryPath = kind === 'character'
    ? `characters/${dymodTestEntryId}.json` as const
    : `worldbooks/${dymodTestEntryId}.json` as const;
  const buildInput = {
    manifestPayloadSource: {
      ...source.input.manifestPayloadSource,
      assets: sourceAssets,
      entries: {
        [dymodTestEntryId]: {
          type: kind,
          path: entryPath,
          defaultEnabled: true,
        },
      },
    },
    files: [
      ...source.input.files.filter(({ path }) => (
        !path.startsWith('worldbooks/') && !path.startsWith('characters/')
        && (assetUsage !== 'package-cover' || path !== 'README.md')
      )),
      { path: entryPath, bytes: canonicalBytes(entityContent) },
    ],
  };
  const built = await buildDymodArchive(buildInput, source.options);
  const artifact = {
    sha256: built.artifactSha256,
    byteLength: built.artifactBytes.byteLength,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  };
  const assets = Object.fromEntries(Object.entries(
    buildInput.manifestPayloadSource.assets,
  ).map(([assetId, asset]) => {
    const blob = blobs.get(asset.blobId);
    if (!blob) throw new TypeError('Fixture asset Blob is unavailable');
    return [assetId, {
      label: asset.label,
      path: asset.path,
      pathname: new URL(blob.url).pathname.slice(1),
      normalizerVersion: 'static-lossless-webp-v3' as const,
      blurDataURL: 'data:image/webp;base64,AAAA',
      blobId: blob.blobId,
      sha256: blob.sha256,
      byteLength: blob.byteLength,
      mediaType: blob.mimeType,
      width: blob.width,
      height: blob.height,
    }] as const;
  }));
  const readmeFile = buildInput.files.find(({ path }) => path === 'README.md');
  const releaseDocument: WorkshopReleaseDocument = {
    schemaVersion: 2,
    package: source.packageIdentity,
    summary: 'Snow',
    artifact,
    dependencies: source.input.manifestPayloadSource.dependencies,
    conflicts: source.input.manifestPayloadSource.conflicts,
    entries: {
      [dymodTestEntryId]: {
        type: kind,
        defaultEnabled: true,
        content: entityContent,
      },
    },
    ordering: source.input.manifestPayloadSource.ordering,
    readme: readmeFile
      ? new TextDecoder().decode(readmeFile.bytes)
      : null,
    styles: {},
    assets,
  };
  const releaseDocumentBytes = canonicalBytes(releaseDocument);
  const release = {
    packageId: source.packageIdentity.id,
    version: source.packageIdentity.version,
    artifact,
    releaseDocumentSha256: sha256(releaseDocumentBytes),
  };
  const marker = formatWorkshopManagedEntryMarkerV1({
    title: source.packageIdentity.displayName,
    packageType: source.packageIdentity.type,
    packageId: source.packageIdentity.id,
    version: source.packageIdentity.version,
    artifactSha256Prefix: artifact.sha256.slice(0, 16),
    entryId: dymodTestEntryId,
  });
  const plan = workshopTavernApplyPlanSchemaV1.parse({
    snapshotId: 'snapshot_fixture_0001',
    registry: {
      trustDomain: 'preview',
      generation: '1',
      indexSha256,
    },
    componentSelection: {
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      selectedComponentIds: [],
    },
    packages: [{
      release,
      entries: [{
        entryId: dymodTestEntryId,
        kind,
        enabled: true,
        displayName: entityContent.displayName,
        images,
      }],
    }],
    worldbookEntries: [{
      identity: {
        packageId: source.packageIdentity.id,
        version: source.packageIdentity.version,
        artifactSha256: artifact.sha256,
        entryId: dymodTestEntryId,
        kind,
      },
      entry: projectWorkshopDymodWorldbookToTavernV1(
        createDymodTestWorldbook(),
        marker,
        true,
      ),
    }],
    regexes: [],
    builtinRegexChanges: [],
    primarySwitches: [],
  });
  return {
    plan,
    releaseDocument,
    transfer: {
      release: { ...release, signingKeyId: dymodTestSigningKeyId },
      releaseDocumentBytes,
      artifactBytes: built.artifactBytes,
    },
  };
}

function withReleaseDocument(
  fixture: VerifierFixture,
  value: unknown,
): VerifierFixture {
  const releaseDocumentBytes = canonicalBytes(value);
  const releaseDocumentSha256 = sha256(releaseDocumentBytes);
  return {
    ...fixture,
    plan: {
      ...fixture.plan,
      packages: fixture.plan.packages.map((pkg) => ({
        ...pkg,
        release: { ...pkg.release, releaseDocumentSha256 },
      })),
    },
    transfer: {
      ...fixture.transfer,
      release: { ...fixture.transfer.release, releaseDocumentSha256 },
      releaseDocumentBytes,
    },
  };
}

describe('Scripts DYM transport verifier against Workshop artifacts', () => {
  let fixture: VerifierFixture;
  let assetFixture: VerifierFixture;
  let characterFixture: VerifierFixture;
  let coverFixture: VerifierFixture;

  beforeAll(async () => {
    [fixture, assetFixture, characterFixture, coverFixture] = await Promise.all([
      createVerifierFixture(),
      createVerifierFixture(1),
      createVerifierFixture(2, 'character'),
      createVerifierFixture(1, 'worldbook', 'package-cover'),
    ]);
  });

  it('accepts an archive built and signed by the Workshop publication path', async () => {
    const verifier = createWorkshopDymodTransportVerifier(registry());
    await expect(verifier.verify({
      plan: fixture.plan,
      artifacts: [fixture.transfer],
    })).resolves.toBeUndefined();
  });

  it('accepts the exact signed README and image resource closure', async () => {
    await expect(createWorkshopDymodTransportVerifier(registry()).verify({
      plan: assetFixture.plan,
      artifacts: [assetFixture.transfer],
    })).resolves.toBeUndefined();
  });

  it('accepts a signed package whose only image is its explicit cover', async () => {
    await expect(createWorkshopDymodTransportVerifier(registry()).verify({
      plan: coverFixture.plan,
      artifacts: [coverFixture.transfer],
    })).resolves.toBeUndefined();
  });

  it('rejects the wrong trust domain or public key', async () => {
    const wrongKey = structuredClone(registry());
    wrongKey.data.keys[dymodTestSigningKeyId]!.value =
      `A${rawPublicKey.slice(1)}`;

    await expect(createWorkshopDymodTransportVerifier(
      registry('production'),
    ).verify({
      plan: fixture.plan,
      artifacts: [fixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    await expect(createWorkshopDymodTransportVerifier(wrongKey).verify({
      plan: fixture.plan,
      artifacts: [fixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

  it('accepts current ReleaseDocuments and rejects non-canonical, legacy, or future ones', async () => {
    const text = new TextDecoder().decode(fixture.transfer.releaseDocumentBytes);
    const paddedBytes = encoder.encode(`${text}\n`);
    const paddedHash = sha256(paddedBytes);
    const padded = {
      ...fixture,
      plan: {
        ...fixture.plan,
        packages: fixture.plan.packages.map((pkg) => ({
          ...pkg,
          release: { ...pkg.release, releaseDocumentSha256: paddedHash },
        })),
      },
      transfer: {
        ...fixture.transfer,
        release: {
          ...fixture.transfer.release,
          releaseDocumentSha256: paddedHash,
        },
        releaseDocumentBytes: paddedBytes,
      },
    };
    const future = withReleaseDocument(fixture, {
      ...fixture.releaseDocument,
      schemaVersion: 3,
    });
    const legacy = withReleaseDocument(fixture, {
      ...fixture.releaseDocument,
      schemaVersion: 1,
    });
    const verifier = createWorkshopDymodTransportVerifier(registry());

    await expect(verifier.verify({
      plan: padded.plan,
      artifacts: [padded.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    await expect(verifier.verify({
      plan: future.plan,
      artifacts: [future.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    await expect(verifier.verify({
      plan: legacy.plan,
      artifacts: [legacy.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    await expect(verifier.verify({
      plan: assetFixture.plan,
      artifacts: [assetFixture.transfer],
    })).resolves.toBeUndefined();
  });

  it.each([
    'sharp-static-webp-v1',
    'sharp-static-cover-webp-v1',
  ])('rejects the removed %s profile at every persisted document boundary', async (
    normalizerVersion,
  ) => {
    const releaseDocument = structuredClone(assetFixture.releaseDocument);
    const asset = Object.values(releaseDocument.assets)[0];
    if (asset === undefined) {
      throw new TypeError('Expected image asset fixture');
    }
    const removedProfileDocument: unknown = {
      ...releaseDocument,
      assets: {
        ...releaseDocument.assets,
        [Object.keys(releaseDocument.assets)[0]!]: {
          ...asset,
          normalizerVersion,
        },
      },
    };
    const removedProfileFixture = withReleaseDocument(
      assetFixture,
      removedProfileDocument,
    );

    expect(workshopReleaseDocumentPersistedSchema.safeParse(
      removedProfileDocument,
    ).success).toBe(false);
    await expect(createWorkshopDymodTransportVerifier(registry()).verify({
      plan: removedProfileFixture.plan,
      artifacts: [removedProfileFixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

  it('rejects release asset pathname identity drift without inventing Registry identity', async () => {
    const releaseDocument = structuredClone(assetFixture.releaseDocument);
    const assetId = Object.keys(releaseDocument.assets)[0];
    const asset = assetId === undefined ? undefined : releaseDocument.assets[assetId];
    if (!assetId || !asset) throw new TypeError('Expected image asset fixture');

    for (const pathname of [
      asset.pathname.replace(
        `/releases/${releaseDocument.package.version}/`,
        '/releases/9.0.0/',
      ),
      asset.pathname.replace(
        /^packages\/[0-9a-f-]+\//u,
        'packages/019b1022-8a8e-7a86-96e8-3d458ac37f09/',
      ),
    ]) {
      const drifted = withReleaseDocument(assetFixture, {
        ...releaseDocument,
        assets: {
          ...releaseDocument.assets,
          [assetId]: { ...asset, pathname },
        },
      });
      await expect(createWorkshopDymodTransportVerifier(registry()).verify({
        plan: drifted.plan,
        artifacts: [drifted.transfer],
      })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    }
  });

  it('rejects plan semantics not authenticated by the release', async () => {
    const tamperedPlan = structuredClone(fixture.plan);
    tamperedPlan.worldbookEntries[0]!.entry.content = 'Injected content';

    await expect(createWorkshopDymodTransportVerifier(registry()).verify({
      plan: tamperedPlan,
      artifacts: [fixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

  it('binds Character displayName and images to the signed artifact', async () => {
    const verifier = createWorkshopDymodTransportVerifier(registry());
    await expect(verifier.verify({
      plan: characterFixture.plan,
      artifacts: [characterFixture.transfer],
    })).resolves.toBeUndefined();

    const tamperedPlan = structuredClone(characterFixture.plan);
    const inventory = tamperedPlan.packages[0]!.entries[0];
    if (inventory?.kind === 'regex' || inventory === undefined) {
      throw new TypeError('Expected Character inventory fixture');
    }
    inventory.displayName = 'Forged Character';
    await expect(verifier.verify({
      plan: tamperedPlan,
      artifacts: [characterFixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });

    const tamperedImages = structuredClone(characterFixture.plan);
    const image = tamperedImages.packages[0]!.entries[0];
    if (image?.kind === 'regex' || image?.images[0] === undefined) {
      throw new TypeError('Expected Character image fixture');
    }
    image.images[0].url = 'https://forged.example/portrait.webp';
    await expect(verifier.verify({
      plan: tamperedImages,
      artifacts: [characterFixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

  it.each([
    ['Worldbook', () => assetFixture],
    ['Character', () => characterFixture],
  ] as const)(
    'rejects %s image URLs outside the signed manifest and release asset closure',
    async (_kind, getFixture) => {
      const exact = getFixture();
      const releaseDocument = structuredClone(exact.releaseDocument);
      const entry = releaseDocument.entries[dymodTestEntryId];
      if (entry?.type === 'regex' || entry?.content.images[0] === undefined) {
        throw new TypeError('Expected entity image fixture');
      }
      entry.content.images[0].url = 'https://evil.example/outside.webp';
      const forged = withReleaseDocument(exact, releaseDocument);
      const plan = structuredClone(forged.plan);
      const inventory = plan.packages[0]!.entries[0];
      if (inventory?.kind === 'regex' || inventory?.images[0] === undefined) {
        throw new TypeError('Expected entity inventory fixture');
      }
      inventory.images[0].url = 'https://evil.example/outside.webp';

      await expect(createWorkshopDymodTransportVerifier(registry()).verify({
        plan,
        artifacts: [forged.transfer],
      })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    },
  );

  it('rejects artifact corruption even when outer hashes are recomputed', async () => {
    const artifactBytes = Uint8Array.from(fixture.transfer.artifactBytes);
    artifactBytes[Math.floor(artifactBytes.byteLength / 2)]! ^= 0x01;
    const artifactSha256 = sha256(artifactBytes);
    const releaseDocument = {
      ...fixture.releaseDocument,
      artifact: {
        ...fixture.releaseDocument.artifact,
        sha256: artifactSha256,
      },
    };
    const updated = withReleaseDocument(fixture, releaseDocument);
    const plan = structuredClone(updated.plan);
    plan.packages[0]!.release.artifact.sha256 = artifactSha256;
    plan.worldbookEntries[0]!.identity.artifactSha256 = artifactSha256;
    plan.worldbookEntries[0]!.entry.name =
      plan.worldbookEntries[0]!.entry.name.replace(
        fixture.releaseDocument.artifact.sha256.slice(0, 16),
        artifactSha256.slice(0, 16),
      );
    const transfer = {
      ...updated.transfer,
      release: {
        ...updated.transfer.release,
        artifact: {
          ...updated.transfer.release.artifact,
          sha256: artifactSha256,
        },
      },
      artifactBytes,
    };

    await expect(createWorkshopDymodTransportVerifier(registry()).verify({
      plan,
      artifacts: [transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });
});

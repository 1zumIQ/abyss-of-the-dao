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
import {
  projectWorkshopDymodWorldbookToTavernV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import type {
  WorkshopDymodPublicKeyRegistryEnvelopeV1,
  WorkshopReleaseDocumentV1,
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
  releaseDocument: WorkshopReleaseDocumentV1;
}>;

async function createVerifierFixture(
  assetCount = 0,
  character = false,
): Promise<VerifierFixture> {
  const source = createDymodTestBuild({ assetCount });
  const characterAssetIds = Object.keys(
    source.input.manifestPayloadSource.assets,
  );
  const characterContent = {
    displayName: 'Snow Character',
    worldbook: createDymodTestWorldbook(),
    ...(characterAssetIds[0] === undefined
      ? {}
      : { portrait: characterAssetIds[0] }),
    portraitVariants: characterAssetIds[1] === undefined
      ? []
      : [{
          id: 'variant_01890d57-02d8-7cc1-98a1-000000000101',
          label: 'Winter',
          image: characterAssetIds[1],
        }],
  };
  const buildInput = character
    ? {
      manifestPayloadSource: {
        ...source.input.manifestPayloadSource,
        entries: {
          [dymodTestEntryId]: {
            type: 'character' as const,
            path: `characters/${dymodTestEntryId}.json` as const,
            defaultEnabled: true,
          },
        },
      },
      files: [{
        path: `characters/${dymodTestEntryId}.json`,
        bytes: canonicalBytes(characterContent),
      }],
    }
    : source.input;
  const built = await buildDymodArchive(buildInput, source.options);
  const artifact = {
    sha256: built.artifactSha256,
    byteLength: built.artifactBytes.byteLength,
    mediaType: 'application/vnd.daoyuan.dymod+zip' as const,
  };
  const blobs = new Map(source.input.manifestPayloadSource.blobs.map((blob) => [
    blob.blobId,
    blob,
  ]));
  const assets = Object.fromEntries(Object.entries(
    source.input.manifestPayloadSource.assets,
  ).map(([assetId, asset]) => {
    const blob = blobs.get(asset.blobId);
    if (!blob) throw new TypeError('Fixture asset Blob is unavailable');
    return [assetId, {
      label: asset.label,
      path: asset.path,
      pathname: new URL(blob.url).pathname.slice(1),
      normalizerVersion: 'sharp-static-webp-v1' as const,
      blobId: blob.blobId,
      sha256: blob.sha256,
      byteLength: blob.byteLength,
      mediaType: blob.mimeType,
      width: blob.width,
      height: blob.height,
    }] as const;
  }));
  const readmeFile = buildInput.files.find(({ path }) => path === 'README.md');
  const releaseDocument: WorkshopReleaseDocumentV1 = {
    schemaVersion: 1,
    package: source.packageIdentity,
    summary: 'Snow',
    artifact,
    dependencies: source.input.manifestPayloadSource.dependencies,
    conflicts: source.input.manifestPayloadSource.conflicts,
    entries: character
      ? {
        [dymodTestEntryId]: {
          type: 'character',
          defaultEnabled: true,
          content: characterContent,
        },
      }
      : {
        [dymodTestEntryId]: {
          type: 'worldbook',
          defaultEnabled: true,
          content: createDymodTestWorldbook(),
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
    packages: [{
      release,
      imageAssets: character
        ? Object.fromEntries(characterAssetIds.slice(0, 2).map((assetId) => {
            const manifestAsset = source.input.manifestPayloadSource.assets[assetId];
            const blob = manifestAsset
              ? blobs.get(manifestAsset.blobId)
              : undefined;
            if (!blob) throw new TypeError('Fixture Character Blob is unavailable');
            return [assetId, blob.url];
          }))
        : {},
      entries: [{
        entryId: dymodTestEntryId,
        kind: character ? 'character' : 'worldbook',
        enabled: true,
        ...(character ? {
          displayName: characterContent.displayName,
          images: [
            ...(characterContent.portrait === undefined ? [] : [{
              assetId: characterContent.portrait,
              theme: 'default',
            }]),
            ...characterContent.portraitVariants.map((variant) => ({
              assetId: variant.image,
              theme: variant.id,
              comment: variant.label,
            })),
          ],
        } : {}),
      }],
    }],
    worldbookEntries: [{
      identity: {
        packageId: source.packageIdentity.id,
        version: source.packageIdentity.version,
        artifactSha256: artifact.sha256,
        entryId: dymodTestEntryId,
        kind: character ? 'character' : 'worldbook',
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

  beforeAll(async () => {
    [fixture, assetFixture, characterFixture] = await Promise.all([
      createVerifierFixture(),
      createVerifierFixture(1),
      createVerifierFixture(2, true),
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

  it('accepts current ReleaseDocuments and rejects non-canonical or future ones', async () => {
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
    const current = withReleaseDocument(assetFixture, {
      ...assetFixture.releaseDocument,
      schemaVersion: 2,
      assets: Object.fromEntries(Object.entries(
        assetFixture.releaseDocument.assets,
      ).map(([assetId, asset]) => [
        assetId,
        { ...asset, blurDataURL: 'data:image/webp;base64,AAAA' },
      ])),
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
      plan: current.plan,
      artifacts: [current.transfer],
    })).resolves.toBeUndefined();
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
    tamperedPlan.packages[0]!.entries[0]!.displayName = 'Forged Character';
    await expect(verifier.verify({
      plan: tamperedPlan,
      artifacts: [characterFixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });

    const tamperedImages = structuredClone(characterFixture.plan);
    const imageAssets = tamperedImages.packages[0]!.imageAssets;
    const assetId = Object.keys(imageAssets)[0]!;
    imageAssets[assetId] = 'https://forged.example/portrait.webp';
    await expect(verifier.verify({
      plan: tamperedImages,
      artifacts: [characterFixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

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

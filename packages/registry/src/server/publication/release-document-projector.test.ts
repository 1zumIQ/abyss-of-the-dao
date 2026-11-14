import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { submissionContentCodec, type SubmissionContentData } from '@daoyuan/domain/submission/content';
import { legacyEntryContentMarker } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE } from '@daoyuan/domain/normalized-image';
import {
  DYMOD_ARTIFACT_MEDIA_TYPE,
  DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
} from '@daoyuan/domain/dymod/media-types';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  workshopTavernApplyPlanSchemaV2,
} from '@daoyuan/domain/tavern';
import {
  createWorkshopDymodTransportVerifier,
} from '@daoyuan/rules/transport/verifier';
import type {
  WorkshopDymodPublicKeyRegistryEnvelopeV1,
} from '@daoyuan/domain/dymod/contracts';
import { describe, expect, it } from 'vitest';

import {
  DYMOD_ARCHIVE_BUILD_PROFILE_V1,
} from '@daoyuan/domain/dymod/build-profile';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V3,
  DYMOD_CONTENT_COMPILER_PROFILE_V4,
  type DymodContentCompilerProfile,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import { buildDymodArchive } from '@daoyuan/rules/dymod-archive';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { readVerifiedPublicationArtifact } from '@daoyuan/publication/server/verified-build-content';
import {
  createDymodTestArchiveOptions,
  dymodTestPublicKeyValue,
} from '@daoyuan/rules/testing/dymod-archive-fixtures';
import {
  publicationBuildCodec,
  publicationObjectLedgerSchema,
} from '@daoyuan/publication/domain';
import {
  publicationBuildPlanCodec,
  type FrozenPublicationPlan,
} from '@daoyuan/publication/domain/build-plan';
import {
  publicationObjectUrl,
  releaseArtifactPathname,
  releaseAssetPathname,
  type PublicationImagePathnameVersion,
} from '@daoyuan/publication/domain/shared';
import {
  workshopRegistryPublicationBusinessPort,
} from '@daoyuan/publication/server/registry-publication-business-port';
import {
  type PublicationFinalizationRead,
} from '@daoyuan/publication/server/persistence';
import {
  createRegistrySnapshotPayloadSignatureBytesV1,
  encodeRegistryCanonicalJson,
  registryIndexWireSchemaV2,
} from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';
import {
  decodeReleaseDocumentVersionedWire,
  releaseDocumentWireSchemaV2,
  releaseDocumentWireSchemaV1,
  releaseDocumentWireSchemaV4,
} from '@daoyuan/domain/registry/release-document';

import {
  RegistryReleaseDocumentProjectionError,
  projectReleaseDocumentWireV1,
} from './release-document-projector';

/** Replays the frozen compiler profile at the recorded Manifest version. */
function compileFixtureContent(
  variant: FixtureVariant = historicalVariant,
  manifestVersion: 1 | 2 | 3 | 4 = variant.manifestVersion,
) {
  return compileDymodContent({
    submissionContent: content,
    verifiedPublicBlobs: fixtureAssets(variant).map(({ object, destination }) => ({
      blobId: object.blobId, url: destination.url, sha256: object.sha256,
      mimeType: object.mimeType, width: object.width, height: object.height, byteLength: object.byteLength,
    })),
  }, { profile: variant.plan.buildProfile.contentCompiler, manifestVersion });
}

function projectFixture(read: PublicationFinalizationRead) {
  const profile = read.build.data.buildPlan.data.buildProfile.contentCompiler;
  const variant = fixtureVariants.find(({ plan: frozen }) => (
    frozen.buildProfile.contentCompiler.schemaVersion === profile.schemaVersion
  ))!;
  return projectReleaseDocumentWireV1(read, workshopRegistryPublicationBusinessPort,
    compileFixtureContent(variant, read.build.data.signedManifest.manifest.schemaVersion));
}

const ids = Object.freeze({
  releasePublication: '01890d57-02d8-7cc1-98a1-123456789a01',
  approval: '01890d57-02d8-7cc1-98a1-123456789a02',
  submission: '01890d57-02d8-7cc1-98a1-123456789a03',
  packageRecord: '01890d57-02d8-7cc1-98a1-123456789a04',
  workItem: '01890d57-02d8-7cc1-98a1-123456789a05',
  snapshot: '01890d57-02d8-7cc1-98a1-123456789a06',
  validationRun: '01890d57-02d8-7cc1-98a1-123456789a07',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a08',
  assetObjectA: '01890d57-02d8-7cc1-98a1-123456789a09',
  assetObjectB: '01890d57-02d8-7cc1-98a1-123456789a0a',
  artifactObject: '01890d57-02d8-7cc1-98a1-123456789a0b',
  build: '01890d57-02d8-7cc1-98a1-123456789a0c',
  release: '01890d57-02d8-7cc1-98a1-123456789a0d',
  privateObjectA: '01890d57-02d8-7cc1-98a1-123456789a0e',
  privateObjectB: '01890d57-02d8-7cc1-98a1-123456789a0f',
});

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const packageName = `${publisherId}.snow`;
const version = '1.0.0';
const publicOrigin = 'https://workshop-assets.example';
const worldbookEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a11';
const characterEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a12';
const regexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a13';
const snowAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a14';
const nightAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a15';
const snowHash = '1'.repeat(64);
const nightHash = '2'.repeat(64);
const artifactHash = '3'.repeat(64);
const inventoryHash = '4'.repeat(64);
const times = Object.freeze({
  frozen: '2026-07-20T00:00:00.000Z',
  written: '2026-07-20T00:01:00.000Z',
  verified: '2026-07-20T00:02:00.000Z',
  built: '2026-07-20T00:03:00.000Z',
});
const registrySnapshotKeyId = 'registry-snapshot-projector-test-v1';
const registryObservedAt = Date.parse('2026-07-21T00:00:00.000Z');

function canonicalIdentity(value: unknown) {
  const canonicalJson = requireCanonicalJson(value);
  return Object.freeze({
    hash: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
    bytes: Buffer.byteLength(canonicalJson, 'utf8'),
  });
}

function worldbook(id: number, enabled: boolean) {
  return {
    ...createDymodTestWorldbook(),
    id,
    keys: ['snow'],
    comment: 'Snow',
    enabled,
  };
}

function normalizedAsset(
  assetId: string,
  label: string,
  path: string,
  sha256: string,
  privateObjectId: string,
) {
  return {
    assetId,
    label,
    path,
    source: {
      kind: 'draft_private' as const,
      environment: 'preview' as const,
      privateObjectId,
      normalizerVersion: 'static-lossless-webp-v3' as const,
      blobId: `sha256:${sha256}` as const,
      sha256,
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: 64,
      height: 96,
      byteLength: 128,
      blurDataURL: 'data:image/webp;base64,AAAA',
    },
  };
}

function contentFixture(): SubmissionContentData {
  const snow = normalizedAsset(
    snowAssetId,
    'Snow',
    'assets/snow.webp',
    snowHash,
    ids.privateObjectA,
  );
  const night = normalizedAsset(
    nightAssetId,
    'Night snow',
    'assets/night.webp',
    nightHash,
    ids.privateObjectB,
  );
  return {
    contentVersion: dymodTestContentVersion,
    package: {
      type: 'mod',
      id: packageId,
      name: packageName,
      version,
      displayName: 'Snow Pack',
      publisherId,
    },
    summary: 'A complete snow package',
    tags: ['story', 'visual'],
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: { 'daoyuan.future.component': '^1.0.0' },
    entries: {
      [worldbookEntryId]: {
        type: 'worldbook',
        content: {
          displayName: 'Snow Worldbook',
          worldbook: worldbook(1, true),
          images: [{
            assetId: snowAssetId,
            theme: 'default',
            tags: ['snow', 'worldbook'],
            comment: 'Worldbook cover',
          }],
        },
      },
      [characterEntryId]: {
        type: 'character',
        content: {
          displayName: 'Snow Character',
          worldbook: worldbook(2, false),
          images: [{
            assetId: nightAssetId,
            theme: 'night',
            tags: ['snow', 'character'],
            comment: 'Night portrait',
          }],
        },
      },
      [regexEntryId]: {
        type: 'regex',
        content: {
          id: '550e8400-e29b-41d4-a716-446655440000',
          scriptName: 'Normalize snow',
          disabled: true,
          runOnEdit: false,
          findRegex: 'snow',
          trimStrings: [],
          replaceString: 'Snow',
          placement: [1, 2],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      },
    },
    openingPresets: {},
    ordering: {
      openingPresetOrder: [],
      worldbookOrder: [worldbookEntryId, characterEntryId],
      regexOrder: [regexEntryId],
      styleOrder: ['assets/theme.css'],
      scriptOrder: [],
    },
    readme: '# Snow Pack\n\n![Snow](./assets/snow.webp)',
    styles: {
      'assets/theme.css': '.snow { background: url("./night.webp"); }\n',
    },
    assets: {
      [snowAssetId]: {
        label: snow.label,
        path: snow.path,
        blobId: snow.source.blobId,
        source: snow.source,
      },
      [nightAssetId]: {
        label: night.label,
        path: night.path,
        blobId: night.source.blobId,
        source: night.source,
      },
    },
  };
}

function verifiedAssetLedger(
  objectId: string,
  ordinal: number,
  assetId: string,
  sha256: string,
  variant: FixtureVariant,
): PublicationFinalizationRead['assets'][number] {
  const pathname = releaseAssetPathname(variant.pathnameVersion, ids.packageRecord, version, sha256);
  const url = publicationObjectUrl(publicOrigin, pathname);
  const parsed = publicationObjectLedgerSchema.parse({
    objectId,
    releasePublicationId: ids.releasePublication,
    ordinal,
    buildPlanHash: variant.buildPlanHash,
    objectInventoryHash: inventoryHash,
    owner: { packageRecordId: ids.packageRecord, packageId, version },
    environment: 'preview',
    store: 'public',
    storeIdentity: 'workshop-preview-blob-public',
    publicOrigin,
    pathname,
    object: {
      kind: 'asset',
      assetId,
      normalizerVersion: 'static-lossless-webp-v3',
      blobId: `sha256:${sha256}`,
      sha256,
      mimeType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
      width: 64,
      height: 96,
      byteLength: 128,
      blurDataURL: 'data:image/webp;base64,AAAA',
    },
    status: 'verified',
    destination: {
      store: 'public',
      url,
      downloadUrl: `${url}?download=1`,
      etag: `etag-${assetId}`,
      contentType: WORKSHOP_NORMALIZED_IMAGE_MIME_TYPE,
    },
    createdAt: times.frozen,
    updatedAt: times.verified,
    writtenAt: times.written,
    verifiedAt: times.verified,
  });
  if (parsed.status !== 'verified' || parsed.object.kind !== 'asset') {
    throw new Error('Expected a verified asset fixture');
  }
  return parsed as PublicationFinalizationRead['assets'][number];
}

function verifiedArtifactLedger(variant: FixtureVariant): PublicationFinalizationRead['artifact'] {
  const pathname = releaseArtifactPathname(ids.packageRecord, version);
  const url = `https://private-workshop-store.example/${pathname}`;
  const parsed = publicationObjectLedgerSchema.parse({
    objectId: ids.artifactObject,
    releasePublicationId: ids.releasePublication,
    ordinal: 2,
    buildPlanHash: variant.buildPlanHash,
    objectInventoryHash: inventoryHash,
    owner: { packageRecordId: ids.packageRecord, packageId, version },
    environment: 'preview',
    store: 'private',
    storeIdentity: 'workshop-preview-blob-private',
    publicOrigin,
    pathname,
    object: {
      kind: 'artifact',
      sha256: artifactHash,
      byteLength: 8_192,
    },
    status: 'verified',
    destination: {
      store: 'private',
      url,
      etag: 'etag-artifact',
      contentType: DYMOD_ARTIFACT_STORAGE_CONTENT_TYPE,
    },
    createdAt: times.frozen,
    updatedAt: times.verified,
    writtenAt: times.written,
    verifiedAt: times.verified,
  });
  if (
    parsed.status !== 'verified'
    || parsed.object.kind !== 'artifact'
  ) {
    throw new Error('Expected a verified artifact fixture');
  }
  return parsed as PublicationFinalizationRead['artifact'];
}

const content = contentFixture();
/** The frozen stored form: Regex/script bodies are resources the compiler read. */
const storedContent = createStoredSubmissionContent(content).content;
const { scriptOrder: _scriptOrder, ...v2Ordering } = content.ordering;
const submissionEnvelope = submissionContentCodec.encode(storedContent);
const submissionIdentity = canonicalIdentity(submissionEnvelope);
const approvalCatalog = Object.freeze({
  schemaVersion: 1,
  data: {
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }, {
        id: 'daoyuan.future.component',
        required: false,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
  },
});
const approvalCatalogHash = canonicalIdentity(approvalCatalog).hash;
const plan: FrozenPublicationPlan = {
  configuration: 'configured',
  plannedReleaseId: ids.release,
  sourceLineage: {
    releasePublicationId: ids.releasePublication,
    approvalDecisionId: ids.approval,
    submissionId: ids.submission,
    packageRecordId: ids.packageRecord,
    workItemId: ids.workItem,
    snapshotId: ids.snapshot,
    snapshotHash: '6'.repeat(64),
    validationRunId: ids.validationRun,
    rulesetVersion: 'workshop-validation-v1',
    reportHash: '8'.repeat(64),
    contentHash: submissionIdentity.hash,
    packageId,
    version,
    baseReleaseId: null,
  },
  environment: 'preview',
  trustDomain: 'preview',
  keyId: 'workshop-preview-v1',
  buildProfile: {
    contentCompiler: DYMOD_CONTENT_COMPILER_PROFILE_V1,
    archive: DYMOD_ARCHIVE_BUILD_PROFILE_V1,
  },
  publicStoreIdentity: 'workshop-preview-blob-public',
  publicOrigin,
  approvalCatalog,
  approvalCatalogHash,
  frozenAt: times.frozen,
};
type FixtureVariant = Readonly<{
  plan: FrozenPublicationPlan;
  planEnvelope: ReturnType<typeof publicationBuildPlanCodec.encode>;
  buildPlanHash: string;
  buildProfileHash: string;
  pathnameVersion: PublicationImagePathnameVersion;
  manifestVersion: 2 | 3 | 4;
}>;

function fixtureVariant(
  contentCompiler: DymodContentCompilerProfile,
  pathnameVersion: PublicationImagePathnameVersion,
  manifestVersion: 2 | 3 | 4,
): FixtureVariant {
  const variantPlan = { ...plan, buildProfile: { ...plan.buildProfile, contentCompiler } };
  const planEnvelope = publicationBuildPlanCodec.encode(variantPlan);
  return Object.freeze({
    plan: variantPlan,
    planEnvelope,
    buildPlanHash: canonicalIdentity(planEnvelope).hash,
    buildProfileHash: canonicalIdentity(variantPlan.buildProfile).hash,
    pathnameVersion,
    manifestVersion,
  });
}

/** A sealed historical build: compiler profile v1, release-keyed images, Manifest v2. */
const historicalVariant = fixtureVariant(DYMOD_CONTENT_COMPILER_PROFILE_V1, 1, 2);
/** A sealed script-capable build: compiler profile v3, release-keyed images, Manifest v3. */
const taggedHistoricalVariant = fixtureVariant(DYMOD_CONTENT_COMPILER_PROFILE_V3, 1, 3);
/** A current build: compiler profile v4, package-shared images, Manifest v4. */
const sharedImageVariant = fixtureVariant(DYMOD_CONTENT_COMPILER_PROFILE_V4, 2, 4);
const fixtureVariants = [historicalVariant, taggedHistoricalVariant, sharedImageVariant] as const;

function buildFixture(variant: FixtureVariant) {
  const compiled = compileFixtureContent(variant);
  const manifest = {
    schemaVersion: compiled.manifestVersion,
    payload: {
      ...compiled.manifestPayloadSource,
      files: compiled.files.map((file) => ({
        path: file.path,
        sha256: createHash('sha256').update(file.bytes).digest('hex'),
        byteLength: file.bytes.byteLength,
      })),
    },
    signature: {
      algorithm: 'Ed25519' as const,
      keyId: 'workshop-preview-v1',
      value: 'A'.repeat(86),
    },
  };
  const manifestIdentity = canonicalIdentity(manifest);
  const buildData = publicationBuildCodec.currentSchema.shape.data.parse({
    buildId: ids.build,
    releasePublicationId: ids.releasePublication,
    attemptId: ids.attempt,
    generation: 1,
    buildPlan: variant.planEnvelope,
    buildPlanHash: variant.buildPlanHash,
    buildProfileHash: variant.buildProfileHash,
    objectInventoryHash: inventoryHash,
    artifactObjectId: ids.artifactObject,
    assetObjectIds: [ids.assetObjectA, ids.assetObjectB],
    signedManifest: {
      manifest,
      sha256: manifestIdentity.hash,
      byteLength: manifestIdentity.bytes,
      signature: {
        algorithm: 'Ed25519',
        keyId: 'workshop-preview-v1',
        trustDomain: 'preview',
      },
    },
    artifact: { sha256: artifactHash, byteLength: 8_192 },
    verification: 'hostile_reader_verified',
    builtAt: times.built,
  });
  const envelope = publicationBuildCodec.encode(buildData);
  return Object.freeze({
    data: buildData,
    envelope,
    hash: canonicalIdentity(envelope).hash,
  });
}

function fixtureAssets(variant: FixtureVariant = historicalVariant): PublicationFinalizationRead['assets'] {
  return [
    verifiedAssetLedger(ids.assetObjectA, 0, snowAssetId, snowHash, variant),
    verifiedAssetLedger(ids.assetObjectB, 1, nightAssetId, nightHash, variant),
  ];
}

function fixture(variant: FixtureVariant = historicalVariant): PublicationFinalizationRead {
  return Object.freeze({
    build: buildFixture(variant),
    submissionContent: Object.freeze({
      data: storedContent,
      envelope: submissionEnvelope,
      hash: submissionIdentity.hash,
      payloadBytes: submissionIdentity.bytes,
    }),
    artifact: verifiedArtifactLedger(variant),
    assets: fixtureAssets(variant),
    relationPackageRecords: Object.freeze({}),
  });
}

async function signedProjectionFixture() {
  const input = fixture();
  const options = createDymodTestArchiveOptions({
    keyId: plan.keyId,
    verificationContext: {
      schemaVersion: 1,
      expectedPackage: content.package,
      packageRecordId: ids.packageRecord,
      publicBlobOrigin: publicOrigin,
      trustedCatalog: approvalCatalog.data,
    },
  });
  const built = await buildDymodArchive(compileFixtureContent(), options);
  const manifestIdentity = canonicalIdentity(built.manifest);
  const buildData = publicationBuildCodec.currentSchema.shape.data.parse({
    ...input.build.data,
    signedManifest: {
      manifest: built.manifest,
      sha256: manifestIdentity.hash,
      byteLength: manifestIdentity.bytes,
      signature: {
        algorithm: 'Ed25519',
        keyId: plan.keyId,
        trustDomain: 'preview',
      },
    },
    artifact: {
      sha256: built.artifactSha256,
      byteLength: built.artifactBytes.byteLength,
    },
  });
  const envelope = publicationBuildCodec.encode(buildData);
  const projected = projectReleaseDocumentWireV1({
    ...input,
    build: {
      data: buildData,
      envelope,
      hash: canonicalIdentity(envelope).hash,
    },
    artifact: {
      ...input.artifact,
      object: {
        ...input.artifact.object,
        sha256: built.artifactSha256,
        byteLength: built.artifactBytes.byteLength,
      },
    },
  }, workshopRegistryPublicationBusinessPort,
  readVerifiedPublicationArtifact(built.artifactBytes, buildData, options.signatureVerifier));
  const releaseDocumentBytes = new TextEncoder().encode(requireCanonicalJson(projected));
  const releaseDocumentSha256 = createHash('sha256')
    .update(releaseDocumentBytes)
    .digest('hex');
  const artifact = projected.artifact;
  const release = {
    packageId,
    version,
    artifact,
    releaseDocumentSha256,
  };
  const emptyDirectory = await identifyOpeningDirectory({schemaVersion: 1, data: {sources: [], presets: [], atoms: {}}});
  const registryIndex = registryIndexWireSchemaV2.parse({
    schemaVersion: 2,
    openingDirectory: openingDirectoryLocator(emptyDirectory),
    cardManifests: [],
    packages: [{
      packageId,
      type: 'mod',
      availability: 'available',
      publisher: {
        publisherId,
        currentDisplayName: 'Projection fixture publisher',
        currentAvatarUrl: null,
      },
      releases: [{
        version,
        availability: 'available',
        displayName: projected.package.displayName,
        summary: projected.summary,
        tags: projected.tags,
        publishedAt: times.built,
        counts: {
          openingPresets: 0,
          dependencies: Object.keys(projected.dependencies).length,
          conflicts: Object.keys(projected.conflicts).length,
          worldbookEntries: Object.values(projected.entries)
            .filter((entry) => entry.type === 'worldbook').length,
          characterEntries: Object.values(projected.entries)
            .filter((entry) => entry.type === 'character').length,
          regexEntries: Object.values(projected.entries)
            .filter((entry) => entry.type === 'regex').length,
          styles: Object.keys(projected.styles).length,
          assets: Object.keys(projected.assets).length,
        },
        dependencies: projected.dependencies,
        conflicts: projected.conflicts,
        artifact,
        releaseDocument: {
          pathname: `packages/${ids.packageRecord}/releases/${version}/release-document.json`,
          sha256: releaseDocumentSha256,
          byteLength: releaseDocumentBytes.byteLength,
          mediaType: 'application/json',
        },
        thumbnail: null,
      }],
    }],
  });
  const registryIndexCanonical = encodeRegistryCanonicalJson(
    registryIndexWireSchemaV2,
    registryIndex,
  );
  const registryIndexSha256 = createHash('sha256')
    .update(registryIndexCanonical.bytes)
    .digest('hex');
  const descriptorPayload = {
    trustDomain: 'preview' as const,
    generation: '1',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl: `${publicOrigin}/`,
    indexPath: `workshop-static/registry/v1/indexes/${registryIndexSha256}.json`,
    indexSha256: registryIndexSha256,
    indexByteLength: registryIndexCanonical.byteLength,
  };
  const registryKeyPair = await nativeSubtleForTest().generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in registryKeyPair)) {
    throw new TypeError('Expected an Ed25519 Registry key pair');
  }
  const protectedBytes =
    createRegistrySnapshotPayloadSignatureBytesV1(
      descriptorPayload,
      registrySnapshotKeyId,
    ).bytes;
  const descriptorSignature = new Uint8Array(
    await nativeSubtleForTest().sign(
      { name: 'Ed25519' },
      registryKeyPair.privateKey,
      Uint8Array.from(protectedBytes).buffer,
    ),
  );
  const registryPublicKey = new Uint8Array(
    await nativeSubtleForTest().exportKey('raw', registryKeyPair.publicKey),
  );
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    schemaVersion: 1,
    ...descriptorPayload,
    signature: {
      algorithm: 'Ed25519',
      keyId: registrySnapshotKeyId,
      value: Buffer.from(descriptorSignature).toString('base64url'),
    },
  });
  const descriptorBytes = encodeRegistryCanonicalJson(
    registrySnapshotDescriptorWireSchemaV1,
    descriptor,
  ).bytes;
  const packageEntries = [];
  for (const entryId of [
    ...projected.ordering.worldbookOrder,
    ...projected.ordering.regexOrder,
  ]) {
    const entry = projected.entries[entryId];
    if (entry === undefined) throw new Error('Expected projected entry');
    packageEntries.push({
      entryId,
      kind: entry.type,
      enabled: entry.defaultEnabled,
      body: { mode: 'restore-signed' as const },
    });
  }
  const tavernPlan = workshopTavernApplyPlanSchemaV2.parse({
    kind: 'source-target',
    snapshotId: 'snapshot_projected_release_0001',
    registry: {
      trustDomain: descriptor.trustDomain,
      generation: descriptor.generation,
      indexSha256: descriptor.indexSha256,
    },
    evidence: [release],
    source: {
      componentSelection: null,
      packages: [],
      cardRegexes: [],
      primaryWorldbooks: [],
    },
    target: {
      componentSelection: {
        coreVersion: '5.2.0',
        cardManifestHash: `sha256:${'c'.repeat(64)}`,
        selectedComponentIds: [],
      },
      packages: [{
        release: {
          packageId: release.packageId,
          version: release.version,
          artifactSha256: release.artifact.sha256,
          releaseDocumentSha256: release.releaseDocumentSha256,
        },
        installationOwnership: 'manual',
        // ReleaseDocument v1-v2 imply entry-content 1.
        contentVersion: 'contentVersion' in projected ? projected.contentVersion : 1,
        entries: packageEntries,
      }],
      cardRegexes: [],
      primaryWorldbooks: [],
    },
  });
  const keyRegistry: WorkshopDymodPublicKeyRegistryEnvelopeV1 = {
    schemaVersion: 1,
    data: {
      trustDomain: 'preview',
      keys: {
        [plan.keyId]: {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: dymodTestPublicKeyValue,
        },
        [registrySnapshotKeyId]: {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: Buffer.from(registryPublicKey).toString('base64url'),
        },
      },
    },
  };
  return {
    verifier: createWorkshopDymodTransportVerifier(keyRegistry, {
      now: () => registryObservedAt,
    }),
    plan: tavernPlan,
    registrySnapshot: {
      descriptorBytes,
      indexBytes: registryIndexCanonical.bytes,
    },
    transfer: {
      release,
      releaseDocumentBytes,
      artifactBytes: built.artifactBytes,
    },
    projected,
  };
}

describe('ReleaseDocument publication projector', () => {
  it('survives the real signed artifact transport boundary after resource compilation', async () => {
    const exact = await signedProjectionFixture();
    expect(exact.projected.readme).toContain(`${publicOrigin}/packages/`);
    expect(exact.projected.styles['assets/theme.css'])
      .toContain(`${publicOrigin}/packages/`);
    const verified = await exact.verifier.verify({
      plan: exact.plan,
      registrySnapshot: exact.registrySnapshot,
      artifacts: [exact.transfer],
    });
    expect(verified.materials).toHaveLength(1);

    const rewrittenDocument = {
      ...exact.projected,
      readme: exact.projected.readme?.replace(
        `${publicOrigin}/packages/`,
        'https://rewritten.example/packages/',
      ) ?? null,
    };
    const releaseDocumentBytes = new TextEncoder().encode(
      requireCanonicalJson(rewrittenDocument),
    );
    const releaseDocumentSha256 = createHash('sha256')
      .update(releaseDocumentBytes)
      .digest('hex');
    const rewrittenPlan = {
      ...exact.plan,
      evidence: exact.plan.evidence.map((release) => ({
        ...release,
        releaseDocumentSha256,
      })),
      target: {
        ...exact.plan.target,
        packages: exact.plan.target.packages.map((pkg) => ({
          ...pkg,
          release: { ...pkg.release, releaseDocumentSha256 },
        })),
      },
    };
    const rewrittenTransfer = {
      ...exact.transfer,
      release: { ...exact.transfer.release, releaseDocumentSha256 },
      releaseDocumentBytes,
    };
    await expect(exact.verifier.verify({
      plan: rewrittenPlan,
      registrySnapshot: exact.registrySnapshot,
      artifacts: [rewrittenTransfer],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'registry-snapshot',
    });
  });

  it('retains the original V1 ReleaseDocument wire for an already signed historical build', () => {
    const input = fixture();
    const current = input.build.data.signedManifest.manifest;
    if (current.schemaVersion !== 2) throw new Error('Expected current build fixture');
    const {openingPresets, ordering: currentOrdering, ...payload} = current.payload;
    expect(Object.keys(openingPresets)).toHaveLength(0);
    expect(currentOrdering.openingPresetOrder).toHaveLength(0);
    const manifest = {...current, schemaVersion: 1 as const, payload: {...payload, ordering: {worldbookOrder: currentOrdering.worldbookOrder, regexOrder: currentOrdering.regexOrder, styleOrder: currentOrdering.styleOrder}}};
    const manifestIdentity = canonicalIdentity(manifest);
    const envelope = publicationBuildCodec.encode({...input.build.data, signedManifest: {...input.build.data.signedManifest, manifest, sha256: manifestIdentity.hash, byteLength: manifestIdentity.bytes}});
    const historical = projectFixture({...input, build: {envelope, data: envelope.data, hash: canonicalIdentity(envelope).hash}});
    expect(historical.schemaVersion).toBe(1);
    expect(releaseDocumentWireSchemaV1.parse(historical)).toEqual(historical);
    expect(historical).not.toHaveProperty('openingPresets');
    expect(historical.ordering).not.toHaveProperty('openingPresetOrder');
  });

  it('projects the complete strict public wire deterministically', () => {
    const input = fixture();
    const projected = projectFixture(input);
    const reversedInput = { ...input, assets: [...input.assets].reverse() };
    const snowUrl = publicationObjectUrl(
      publicOrigin,
      releaseAssetPathname(1, ids.packageRecord, version, snowHash),
    );
    const nightUrl = publicationObjectUrl(
      publicOrigin,
      releaseAssetPathname(1, ids.packageRecord, version, nightHash),
    );

    expect(projected).toEqual({
      schemaVersion: 2,
      openingPresets: {},
      package: content.package,
      summary: content.summary,
      tags: content.tags,
      artifact: {
        sha256: artifactHash,
        byteLength: 8_192,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      dependencies: content.dependencies,
      conflicts: content.conflicts,
      entries: {
        [worldbookEntryId]: {
          type: 'worldbook',
          defaultEnabled: true,
          content: {
            displayName: 'Snow Worldbook',
            worldbook: worldbook(1, true),
            images: [{
              url: snowUrl,
              theme: 'default',
              tags: ['snow', 'worldbook'],
              comment: 'Worldbook cover',
            }],
          },
        },
        [characterEntryId]: {
          type: 'character',
          defaultEnabled: false,
          content: {
            displayName: 'Snow Character',
            worldbook: worldbook(2, false),
            images: [{
              url: nightUrl,
              theme: 'night',
              tags: ['snow', 'character'],
              comment: 'Night portrait',
            }],
          },
        },
        [regexEntryId]: {
          type: 'regex',
          defaultEnabled: false,
          content: content.entries[regexEntryId]!.content,
        },
      },
      ordering: v2Ordering,
      readme: `# Snow Pack\n\n![Snow](${snowUrl})\n`,
      styles: {
        'assets/theme.css': `.snow { background: url("${nightUrl}"); }\n`,
      },
      assets: {
        [snowAssetId]: {
          label: 'Snow',
          path: 'assets/snow.webp',
          pathname: releaseAssetPathname(1, ids.packageRecord, version, snowHash),
          normalizerVersion: 'static-lossless-webp-v3',
          blobId: `sha256:${snowHash}`,
          sha256: snowHash,
          byteLength: 128,
          mediaType: 'image/webp',
          width: 64,
          height: 96,
          blurDataURL: 'data:image/webp;base64,AAAA',
        },
        [nightAssetId]: {
          label: 'Night snow',
          path: 'assets/night.webp',
          pathname: releaseAssetPathname(1, ids.packageRecord, version, nightHash),
          normalizerVersion: 'static-lossless-webp-v3',
          blobId: `sha256:${nightHash}`,
          sha256: nightHash,
          byteLength: 128,
          mediaType: 'image/webp',
          width: 64,
          height: 96,
          blurDataURL: 'data:image/webp;base64,AAAA',
        },
      },
    });
    expect(releaseDocumentWireSchemaV2.parse(projected)).toEqual(projected);
    expect(encodeRegistryCanonicalJson(
      releaseDocumentWireSchemaV2,
      projectFixture(reversedInput),
    ).canonicalJson).toBe(encodeRegistryCanonicalJson(
      releaseDocumentWireSchemaV2,
      projected,
    ).canonicalJson);
  });

  it('projects ReleaseDocument v4 with the ledger\'s package-shared pathnames for a Manifest v4 build', () => {
    const input = fixture(sharedImageVariant);
    expect(input.build.data.signedManifest.manifest.schemaVersion).toBe(4);
    const projected = projectFixture(input);
    const snowPathname = `packages/${ids.packageRecord}/assets/${snowHash}.webp`;
    const nightPathname = `packages/${ids.packageRecord}/assets/${nightHash}.webp`;

    expect(projected.schemaVersion).toBe(4);
    expect(releaseDocumentWireSchemaV4.parse(projected)).toEqual(projected);
    expect(Object.values(projected.assets).map(({ pathname }) => pathname).sort())
      .toEqual([snowPathname, nightPathname].sort());
    expect(projected.readme).toContain(publicationObjectUrl(publicOrigin, snowPathname));
    expect(projected.styles['assets/theme.css'])
      .toContain(publicationObjectUrl(publicOrigin, nightPathname));
    const decoded = decodeReleaseDocumentVersionedWire(projected);
    expect(decoded.sourceSchemaVersion).toBe(4);
    expect(decoded.current.schemaVersion).toBe(4);
  });

  it.each([
    [historicalVariant, 2],
    [taggedHistoricalVariant, 3],
  ] as const)('keeps the release-keyed ReleaseDocument of a sealed historical build', (variant, schemaVersion) => {
    const projected = projectFixture(fixture(variant));

    expect(projected.schemaVersion).toBe(schemaVersion);
    expect(Object.values(projected.assets).map(({ pathname }) => pathname).sort()).toEqual([
      `packages/${ids.packageRecord}/releases/${version}/assets/${snowHash}.webp`,
      `packages/${ids.packageRecord}/releases/${version}/assets/${nightHash}.webp`,
    ].sort());
  });

  it('fails closed when a Manifest v4 build\'s ledger names a release-keyed image', () => {
    const input = fixture(sharedImageVariant);
    const releaseKeyed = input.assets.map((asset) => {
      const pathname = releaseAssetPathname(1, ids.packageRecord, version, asset.object.sha256);
      const url = publicationObjectUrl(publicOrigin, pathname);
      return { ...asset, pathname, destination: { ...asset.destination, url, downloadUrl: `${url}?download=1` } };
    });

    expect(() => projectFixture({ ...input, assets: releaseKeyed }))
      .toThrow(RegistryReleaseDocumentProjectionError);
  });

  it('rejects a signed file identity that differs from the supplied compiled content', () => {
    const input = fixture();
    const manifest = structuredClone(input.build.data.signedManifest.manifest);
    const readme = manifest.payload.files.find(({ path }) => path === 'README.md');
    if (readme === undefined) throw new Error('Expected README fixture');
    readme.sha256 = 'f'.repeat(64);
    const manifestIdentity = canonicalIdentity(manifest);
    const buildData = publicationBuildCodec.currentSchema.shape.data.parse({
      ...input.build.data,
      signedManifest: {
        ...input.build.data.signedManifest,
        manifest,
        sha256: manifestIdentity.hash,
        byteLength: manifestIdentity.bytes,
      },
    });
    const envelope = publicationBuildCodec.encode(buildData);
    const tampered = {
      ...input,
      build: {
        data: buildData,
        envelope,
        hash: canonicalIdentity(envelope).hash,
      },
    };

    expect(() => projectFixture(tampered)).toThrow(RegistryReleaseDocumentProjectionError);
  });

  it.each([
    ['summary', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        data: {
          ...input.submissionContent.data,
          summary: 'Hostile mutable summary',
        },
      },
    })],
    ['README', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        data: {
          ...input.submissionContent.data,
          readme: '# Hostile mutable README',
        },
      },
    })],
    ['CSS body', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        data: {
          ...input.submissionContent.data,
          styles: { 'assets/theme.css': '.hostile { display: block; }\n' },
        },
      },
    })],
    ['entry body', (input: PublicationFinalizationRead) => {
      const entry = input.submissionContent.data.entries[worldbookEntryId];
      if (entry?.type !== 'worldbook') throw new Error('Expected Worldbook fixture');
      return {
        ...input,
        submissionContent: {
          ...input.submissionContent,
          data: {
            ...input.submissionContent.data,
            entries: {
              ...input.submissionContent.data.entries,
              [worldbookEntryId]: {
                ...entry,
                content: {
                  ...entry.content,
                  worldbook: { ...entry.content.worldbook, content: 'Hostile mutable body' },
                },
              },
            },
          },
        },
      };
    }],
  ])('rejects a mutable %s that differs from the frozen envelope', (_label, mutate) => {
    expect(() => projectFixture(mutate(fixture())))
      .toThrow(RegistryReleaseDocumentProjectionError);
  });

  it('accepts a backfilled submission envelope that keeps its recorded identity', () => {
    const input = fixture();
    const stored = input.submissionContent.data.entries[regexEntryId];
    if (stored === undefined || !('source' in stored) || stored.source.kind !== 'draft_private') {
      throw new Error('Expected a draft-private Regex reference fixture');
    }
    // The backfilled v3 form: only the moved body is a marker naming its resource.
    const markedEnvelope = {
      schemaVersion: 3,
      data: {
        ...submissionEnvelope.data,
        entries: {
          ...submissionEnvelope.data.entries,
          [regexEntryId]: {
            type: 'regex',
            content: legacyEntryContentMarker(stored.source, {
              name: stored.name,
              enabled: stored.enabled,
              localId: 'localId' in stored ? stored.localId : null,
            }),
          },
        },
      },
    };
    const marked = {
      ...input,
      submissionContent: { ...input.submissionContent, envelope: markedEnvelope },
    };
    expect(canonicalIdentity(markedEnvelope).hash).not.toBe(input.submissionContent.hash);

    expect(projectFixture(marked)).toEqual(projectFixture(input));
    expect(() => projectFixture({
      ...marked,
      submissionContent: { ...marked.submissionContent, hash: 'f'.repeat(64) },
    })).toThrow(RegistryReleaseDocumentProjectionError);
  });

  it('rejects an unmarked submission envelope whose hash differs from its record', () => {
    const input = fixture();
    expect(() => projectFixture({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        envelope: { ...submissionEnvelope, data: { ...submissionEnvelope.data, summary: 'Rewritten summary' } },
      },
    })).toThrow(RegistryReleaseDocumentProjectionError);
  });

  it.each([
    ['publication lineage', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        data: {
          ...input.submissionContent.data,
          package: { ...input.submissionContent.data.package, version: '2.0.0' },
        },
      },
    })],
    ['entry inventory count', (input: PublicationFinalizationRead) => {
      const entries = { ...input.submissionContent.data.entries };
      delete entries[regexEntryId];
      return {
        ...input,
        submissionContent: {
          ...input.submissionContent,
          data: { ...input.submissionContent.data, entries },
        },
      };
    }],
    ['object inventory count', (input: PublicationFinalizationRead) => ({
      ...input,
      assets: input.assets.slice(0, 1),
    })],
    ['public asset pathname', (input: PublicationFinalizationRead) => ({
      ...input,
      assets: [{
        ...input.assets[0]!,
        pathname: releaseAssetPathname(1, ids.packageRecord, version, 'e'.repeat(64)),
      }, ...input.assets.slice(1)],
    })],
    ['asset LQIP absence', (input: PublicationFinalizationRead) => {
      const first = input.assets[0]!;
      const { blurDataURL, ...object } = first.object;
      void blurDataURL;
      return {
        ...input,
        assets: [{ ...first, object }, ...input.assets.slice(1)],
      } as unknown as PublicationFinalizationRead;
    }],
    ['asset LQIP media type', (input: PublicationFinalizationRead) => {
      const first = input.assets[0]!;
      return {
        ...input,
        assets: [{
          ...first,
          object: {
            ...first.object,
            blurDataURL: 'data:image/png;base64,AAAA',
          },
        }, ...input.assets.slice(1)],
      } as PublicationFinalizationRead;
    }],
    ['artifact content identity', (input: PublicationFinalizationRead) => ({
      ...input,
      artifact: {
        ...input.artifact,
        object: { ...input.artifact.object, sha256: 'f'.repeat(64) },
      },
    })],
    ['verified submission identity', (input: PublicationFinalizationRead) => ({
      ...input,
      submissionContent: {
        ...input.submissionContent,
        payloadBytes: input.submissionContent.payloadBytes + 1,
      },
    })],
  ])('fails closed on a %s mismatch', (_label, mutate) => {
    expect(() => projectFixture(mutate(fixture())))
      .toThrow(RegistryReleaseDocumentProjectionError);
  });
});

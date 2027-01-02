import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { builtinDlcs } from '@daoyuan/content/workshop-identity';
import { runPromise } from '@daoyuan/effect-kit/run';
import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { createHash } from 'node:crypto';

import {
  workshopTavernApplyPlanSchemaV3,
  workshopTavernVerificationPlan,
  type WorkshopTavernApplyPlan,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/domain/tavern';
import { lowerWorkshopEntryOperations } from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import {
  createWorkshopDymodTransportVerifier,
  verifyWorkshopDymodRelease,
} from '@daoyuan/rules/transport/verifier';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import {
  workshopReleaseDocumentPersistedSchema,
  workshopReleaseDocumentSchemaV4,
  normalizeWorkshopReleaseDocument,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@daoyuan/domain/normalized-image';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { buildDymodArchive, type BuildDymodArchiveInput } from './builder';
import {
  createDymodTestBuild,
  dymodTestEntryId,
  dymodTestPackageRecordId,
  dymodTestSigningKeyId,
} from '@daoyuan/rules/testing/dymod-archive-fixtures';
import {
  testTextBody,
  createTestTextPatch,
  createDymodTestWorldbook,
} from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  encodeRegistryCanonicalJson,
  encodeVerifiedRegistryIndex,
  decodeRegistryIndexWire,
  registryIndexWireSchemaV2,
} from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';

import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';

// Records each byte snapshot the verifier frees, with its length when freed.
const released = vi.hoisted((): { bytes: Uint8Array; byteLength: number }[] => []);
vi.mock('@daoyuan/schema/owned-bytes', async (importOriginal) => {
  const original = await importOriginal<typeof import('@daoyuan/schema/owned-bytes')>();
  return {
    ...original,
    releaseOwnedBytes(bytes: Uint8Array) {
      released.push({ bytes, byteLength: bytes.byteLength });
      original.releaseOwnedBytes(bytes);
    },
  };
});

const rawPublicKey =
  '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo';
const secondEntryId = 'entry_018f0f24-7b6c-7a11-8bc4-121212121213';
const encoder = new TextEncoder();
const registrySnapshotSigningKeyId = 'registry-snapshot-test-v1';
const registryObservedAt = Date.parse('2026-08-24T12:00:00.000Z');
let registrySnapshotPrivateKey: CryptoKey;
let registrySnapshotPublicKeyValue = '';

function matchesRawKey(format: string, input: BufferSource | JsonWebKey, expected: string): boolean {
  if (format !== 'raw') return false;
  if (ArrayBuffer.isView(input)) {
    return base64url(new Uint8Array(input.buffer, input.byteOffset, input.byteLength)) === expected;
  }
  return input instanceof ArrayBuffer && base64url(new Uint8Array(input)) === expected;
}

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function canonicalBytes(value: unknown): Uint8Array {
  return encoder.encode(canonicalizeJson(value));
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
        [registrySnapshotSigningKeyId]: {
          algorithm: 'Ed25519',
          format: 'raw',
          encoding: 'base64url',
          value: registrySnapshotPublicKeyValue,
        },
      },
    },
  };
}

function transportVerifier(
  publicKeyRegistry: unknown = registry(),
  observedAtEpochMilliseconds = registryObservedAt,
) {
  return createWorkshopDymodTransportVerifier(publicKeyRegistry, {
    now: () => observedAtEpochMilliseconds,
  });
}

type VerifierFixture = Readonly<{
  plan: WorkshopTavernApplyPlan;
  registrySnapshot: Readonly<{
    descriptorBytes: Uint8Array;
    indexBytes: Uint8Array;
  }>;
  transfer: WorkshopTavernArtifactTransferV1;
  releaseDocument: WorkshopReleaseDocument;
}>;

async function createRegistrySnapshot(
  releaseDocument: WorkshopReleaseDocument,
  releaseDocumentBytes: Uint8Array,
) {
  const entryCounts = Object.values(releaseDocument.entries).reduce(
    (counts, entry) => ({
      worldbookEntries: counts.worldbookEntries
        + (entry.type === 'worldbook' ? 1 : 0),
      characterEntries: counts.characterEntries
        + (entry.type === 'character' ? 1 : 0),
      regexEntries: counts.regexEntries + (entry.type === 'regex' ? 1 : 0),
    }),
    { worldbookEntries: 0, characterEntries: 0, regexEntries: 0 },
  );
  const packageIdentity = releaseDocument.package;
  const releaseProjection = {
    version: packageIdentity.version,
    availability: 'available' as const,
    displayName: packageIdentity.displayName,
    summary: releaseDocument.summary,
    tags: releaseDocument.tags,
    publishedAt: '2026-08-23T00:00:00.000Z',
    counts: {
      openingPresets: Object.keys(releaseDocument.openingPresets).length,
      dependencies: Object.keys(releaseDocument.dependencies).length,
      conflicts: Object.keys(releaseDocument.conflicts).length,
      ...entryCounts,
      styles: Object.keys(releaseDocument.styles).length,
      assets: Object.keys(releaseDocument.assets).length,
    },
    dependencies: releaseDocument.dependencies,
    conflicts: releaseDocument.conflicts,
    artifact: releaseDocument.artifact,
    releaseDocument: {
      pathname: `packages/${dymodTestPackageRecordId}/releases/`
        + `${packageIdentity.version}/release-document.json`,
      sha256: sha256(releaseDocumentBytes),
      byteLength: releaseDocumentBytes.byteLength,
      mediaType: 'application/json' as const,
    },
    thumbnail: null,
  };
  const directory = await identifyOpeningDirectory(buildOpeningDirectory([{
    packageId: packageIdentity.id,
    version: packageIdentity.version,
    displayName: packageIdentity.displayName,
    openingPresets: releaseDocument.openingPresets,
    openingPresetOrder: releaseDocument.ordering.openingPresetOrder,
  }]));
  const indexInput = {
    schemaVersion: 2,
    openingDirectory: openingDirectoryLocator(directory),
    cardManifests: [],
    packages: [{
      packageId: packageIdentity.id,
      type: packageIdentity.type,
      availability: 'available',
      publisher: packageIdentity.type === 'mod'
        ? {
            publisherId: packageIdentity.publisherId,
            currentDisplayName: 'Snow publisher',
            currentAvatarUrl: null,
          }
        : null,
      releases: [releaseProjection],
    }],
  };
  const index = registryIndexWireSchemaV2.parse(indexInput);
  const indexBytes = canonicalBytes(index);
  const indexSha256 = sha256(indexBytes);
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt: '2026-08-24T00:00:00.000Z',
    expiresAt: '2026-08-31T00:00:00.000Z',
    contentBaseUrl: 'https://workshop-content.example/',
    indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
    indexSha256,
    indexByteLength: indexBytes.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId: registrySnapshotSigningKeyId,
      value: 'A'.repeat(86),
    },
  });
  const protectedBytes = createRegistrySnapshotProtectedSignatureBytesV1(
    descriptor,
  ).bytes;
  const signature = new Uint8Array(await nativeSubtleForTest().sign(
    { name: 'Ed25519' },
    registrySnapshotPrivateKey,
    Uint8Array.from(protectedBytes).buffer,
  ));
  const signedDescriptor = registrySnapshotDescriptorWireSchemaV1.parse({
    ...descriptor,
    signature: { ...descriptor.signature, value: base64url(signature) },
  });
  return Object.freeze({
    transfer: Object.freeze({
      descriptorBytes: encodeRegistryCanonicalJson(
        registrySnapshotDescriptorWireSchemaV1,
        signedDescriptor,
      ).bytes,
      indexBytes,
    }),
    identity: Object.freeze({
      trustDomain: signedDescriptor.trustDomain,
      generation: signedDescriptor.generation,
      indexSha256: signedDescriptor.indexSha256,
    }),
  });
}

function decodeRegistryDescriptor(bytes: Uint8Array) {
  return registrySnapshotDescriptorWireSchemaV1.parse(JSON.parse(
    new TextDecoder('utf-8', { fatal: true }).decode(bytes),
  ));
}

async function signRegistryDescriptor(
  descriptorInput: unknown,
): Promise<Uint8Array> {
  const descriptor = registrySnapshotDescriptorWireSchemaV1.parse(
    descriptorInput,
  );
  const signature = new Uint8Array(await nativeSubtleForTest().sign(
    { name: 'Ed25519' },
    registrySnapshotPrivateKey,
    Uint8Array.from(
      createRegistrySnapshotProtectedSignatureBytesV1(descriptor).bytes,
    ).buffer,
  ));
  return encodeRegistryCanonicalJson(
    registrySnapshotDescriptorWireSchemaV1,
    {
      ...descriptor,
      signature: { ...descriptor.signature, value: base64url(signature) },
    },
  ).bytes;
}

async function bindRegistryIndexBytes(
  baseline: VerifierFixture['registrySnapshot'],
  indexBytes: Uint8Array,
  descriptorChanges: Readonly<Record<string, unknown>> = {},
) {
  const descriptor = decodeRegistryDescriptor(baseline.descriptorBytes);
  const indexSha256 = sha256(indexBytes);
  return Object.freeze({
    descriptorBytes: await signRegistryDescriptor({
      ...descriptor,
      indexPath: `workshop-static/registry/v1/indexes/${indexSha256}.json`,
      indexSha256,
      indexByteLength: indexBytes.byteLength,
      ...descriptorChanges,
      signature: { ...descriptor.signature, value: 'A'.repeat(86) },
    }),
    indexBytes,
  });
}

const scriptEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abf';
const scriptContent = {
  name: 'Round counter',
  enabled: true,
  content: "eventOn('message_received', () => {});",
  info: '',
  button: { enabled: true, buttons: [] },
  data: {},
  export_with: { data: true, button: true },
};

async function createVerifierFixture(
  assetCount = 0,
  kind: 'worldbook' | 'character' | 'regex' = 'worldbook',
  assetUsage: 'content' | 'entry-markdown' | 'package-cover' = 'content',
  includeSecondEntry = false,
  characterDisplayName = 'Snow Character',
  includeScriptEntry = false,
  scriptPaddingBytes = 0,
  /** The current Manifest v4 with package-shared images, or a shipped release-keyed version. */
  manifestVersion: 2 | 3 | 4 = 4,
): Promise<VerifierFixture> {
  if (manifestVersion === 2 && includeScriptEntry) throw new TypeError('Manifest v2 predates script entries');
  const script = scriptPaddingBytes === 0
    ? scriptContent
    : { ...scriptContent, content: `${scriptContent.content}\n// ${'x'.repeat(scriptPaddingBytes)}` };
  const source = createDymodTestBuild({ assetCount, manifestVersion: manifestVersion === 4 ? 4 : 3 });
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
  const images = assetUsage === 'content' ? imageAssetIds.map((assetId, index) => {
    const asset = sourceAssets[assetId];
    const blob = asset === undefined ? undefined : blobs.get(asset.blobId);
    if (!blob) throw new TypeError('Fixture image Blob is unavailable');
    return {
      url: blob.url,
      theme: index === 0 ? 'default' : `winter-${index}`,
      tags: index === 0 ? ['snow'] : ['snow', 'winter'],
      ...(index === 0 ? {} : { comment: `Winter image ${index}` }),
    };
  }) : [];
  const entryMarkdownAsset = assetUsage === 'entry-markdown'
    ? blobs.get(sourceAssets[imageAssetIds[0]!]?.blobId ?? '')
    : undefined;
  const releaseEntry: WorkshopReleaseDocument['entries'][string] =
    kind === 'regex'
      ? {
          type: 'regex',
          operation: 'add',
          defaultEnabled: true,
          content: {
            id: '123e4567-e89b-42d3-a456-426614174000',
            scriptName: 'Snow Regex',
            disabled: false,
            runOnEdit: false,
            findRegex: 'snow',
            trimStrings: [],
            replaceString: 'snow',
            placement: [1, 2],
            substituteRegex: 0,
            minDepth: null,
            maxDepth: null,
            markdownOnly: false,
            promptOnly: false,
          },
        }
      : {
          type: kind,
          operation: 'add',
          defaultEnabled: true,
          content: {
            displayName: kind === 'character'
              ? characterDisplayName
              : 'Snow Worldbook',
            worldbook: {
              ...createDymodTestWorldbook(),
              ...(entryMarkdownAsset
                ? {
                    content: [
                      '<context data-origin="author">Snow falls.</context>',
                      '',
                      `![Body only](${entryMarkdownAsset.url})`,
                    ].join('\n'),
                  }
                : {}),
            },
            images,
          },
        };
  if (isWorkshopReplacementEntry(releaseEntry)) throw new TypeError('Expected an added entry');
  const entityContent = releaseEntry.content;
  const entryPath = releaseEntry.type === 'character'
    ? `characters/${dymodTestEntryId}.json` as const
    : releaseEntry.type === 'regex'
      ? `regex/${dymodTestEntryId}.json` as const
      : `worldbooks/${dymodTestEntryId}.json` as const;
  const secondEntityContent = {
    displayName: 'Snow Worldbook II',
    worldbook: { ...createDymodTestWorldbook(), id: 8 },
    images: [],
  };
  const secondEntryPath = `worldbooks/${secondEntryId}.json` as const;
  const scriptEntryPath = `scripts/${scriptEntryId}.json` as const;
  const buildInput = {
    manifestVersion,
    manifestPayloadSource: {
      ...source.input.manifestPayloadSource,
      assets: sourceAssets,
      entries: {
        [dymodTestEntryId]: {
          type: releaseEntry.type,
          path: entryPath,
          defaultEnabled: true,
        },
        ...(includeSecondEntry ? {
          [secondEntryId]: {
            type: 'worldbook' as const,
            path: secondEntryPath,
            defaultEnabled: true,
          },
        } : {}),
        ...(includeScriptEntry ? {
          [scriptEntryId]: {
            type: 'script' as const,
            path: scriptEntryPath,
            defaultEnabled: script.enabled,
          },
        } : {}),
      },
      ordering: {
        ...source.input.manifestPayloadSource.ordering,
        worldbookOrder: [
          ...(releaseEntry.type === 'regex' ? [] : [dymodTestEntryId]),
          ...(includeSecondEntry ? [secondEntryId] : []),
        ],
        regexOrder: releaseEntry.type === 'regex' ? [dymodTestEntryId] : [],
        scriptOrder: includeScriptEntry ? [scriptEntryId] : [],
      },
    },
    files: [
      ...source.input.files.filter(({ path }) => (
        !path.startsWith('worldbooks/') && !path.startsWith('characters/')
        && (assetUsage === 'content' || path !== 'README.md')
      )),
      { path: entryPath, bytes: canonicalBytes(entityContent) },
      ...(includeSecondEntry ? [{
        path: secondEntryPath,
        bytes: canonicalBytes(secondEntityContent),
      }] : []),
      ...(includeScriptEntry ? [{ path: scriptEntryPath, bytes: canonicalBytes(script) }] : []),
    ],
  };
  const { contentVersion: _contentVersion, ...unversionedSource } = buildInput.manifestPayloadSource;
  const { scriptOrder: _scriptOrder, ...unversionedOrdering } = buildInput.manifestPayloadSource.ordering;
  const built = await buildDymodArchive(manifestVersion === 2
    ? {
        manifestVersion: 2,
        manifestPayloadSource: {
          ...unversionedSource,
          entries: Object.fromEntries(Object.entries(unversionedSource.entries).map(([entryId, entry]) => {
            if (entry.type === 'script') throw new TypeError('Manifest v2 predates script entries');
            return [entryId, entry];
          })),
          ordering: unversionedOrdering,
        },
        files: buildInput.files,
      } as BuildDymodArchiveInput
    : buildInput as BuildDymodArchiveInput, source.options);
  expect(built.manifest.schemaVersion).toBe(manifestVersion);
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
  const normalizedReleaseDocument: WorkshopReleaseDocument = {
    // A ReleaseDocument names its images as its Manifest does: v4 package-keyed, v1–v3 release-keyed.
    schemaVersion: manifestVersion === 4 ? 4 : 3,
    contentVersion: manifestVersion === 2 ? 1 : buildInput.manifestPayloadSource.contentVersion,
    openingPresets: buildInput.manifestPayloadSource.openingPresets,
    package: source.packageIdentity,
    summary: 'Snow',
    tags: ['story'],
    artifact,
    dependencies: source.input.manifestPayloadSource.dependencies,
    conflicts: source.input.manifestPayloadSource.conflicts,
    entries: {
      [dymodTestEntryId]: releaseEntry,
      ...(includeSecondEntry ? {
        [secondEntryId]: {
          type: 'worldbook' as const,
          operation: 'add' as const,
          defaultEnabled: true,
          content: secondEntityContent,
        },
      } : {}),
      ...(includeScriptEntry ? {
        [scriptEntryId]: {
          type: 'script' as const,
          operation: 'add' as const,
          defaultEnabled: script.enabled,
          content: script,
        },
      } : {}),
    },
    ordering: manifestVersion === 2
      ? { ...unversionedOrdering, scriptOrder: [] }
      : buildInput.manifestPayloadSource.ordering,
    readme: readmeFile
      ? new TextDecoder().decode(readmeFile.bytes)
      : null,
    styles: {},
    assets,
  };
  // Entries signed without operations state none; the normalized document reads them as additions.
  const persistedEntries = lowerWorkshopEntryOperations(normalizedReleaseDocument.entries, normalizedReleaseDocument.contentVersion);
  const { contentVersion: _documentContentVersion, ...unversionedDocument } = normalizedReleaseDocument;
  const persistedReleaseDocument = manifestVersion === 2
    ? { ...unversionedDocument, entries: persistedEntries, schemaVersion: 2, ordering: unversionedOrdering }
    : { ...normalizedReleaseDocument, entries: persistedEntries };
  // What the verifier reads the persisted bytes as; the normalization test proves the pairing.
  const releaseDocument = normalizedReleaseDocument;
  const releaseDocumentBytes = canonicalBytes(persistedReleaseDocument);
  const release = {
    packageId: source.packageIdentity.id,
    version: source.packageIdentity.version,
    artifact,
    releaseDocumentSha256: sha256(releaseDocumentBytes),
  };
  const registryAuthority = await createRegistrySnapshot(
    releaseDocument,
    releaseDocumentBytes,
  );
  const plan = workshopTavernApplyPlanSchemaV3.parse({
    kind: 'source-target',
    snapshotId: 'snapshot_fixture_0001',
    registry: registryAuthority.identity,
    evidence: [release],
    source: {
      packages: [],
      cardRegexes: [],
      primaryWorldbooks: [],
      cardScripts: [],
      replacements: [],
    },
    target: {
      packages: [{
        release: {
          packageId: release.packageId,
          version: release.version,
          artifactSha256: release.artifact.sha256,
          releaseDocumentSha256: release.releaseDocumentSha256,
        },
        installationOwnership: 'manual',
        contentVersion: releaseDocument.contentVersion,
        entries: [{
          entryId: dymodTestEntryId,
          kind: releaseEntry.type,
          enabled: true,
          body: { mode: 'restore-signed' },
        }, ...(includeSecondEntry ? [{
          entryId: secondEntryId,
          kind: 'worldbook' as const,
          enabled: true,
          body: { mode: 'restore-signed' as const },
        }] : []), ...(includeScriptEntry ? [{
          entryId: scriptEntryId,
          kind: 'script' as const,
          enabled: script.enabled,
          body: { mode: 'restore-signed' as const },
        }] : [])],
      }],
      cardRegexes: [],
      primaryWorldbooks: [],
      cardScripts: [],
      replacements: [],
    },
  });
  return {
    plan,
    registrySnapshot: registryAuthority.transfer,
    releaseDocument,
    transfer: {
      release,
      releaseDocumentBytes,
      artifactBytes: built.artifactBytes,
    },
  };
}

/** The signed body of the fixture's added entry. */
function addedContent(document: WorkshopReleaseDocument, entryId = dymodTestEntryId) {
  const entry = document.entries[entryId];
  if (entry === undefined || isWorkshopReplacementEntry(entry)) throw new TypeError('Expected an added entry');
  return entry.content;
}

/** The persisted form of a normalized document: entries signed without operations state none. */
function persistedReleaseDocument(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('entries' in value) || !('contentVersion' in value)) return value;
  const document = value as WorkshopReleaseDocument;
  if (typeof document.contentVersion !== 'number') return value;
  return { ...document, entries: lowerWorkshopEntryOperations(document.entries, document.contentVersion) ?? document.entries };
}

async function withReleaseDocument(
  fixture: VerifierFixture,
  normalizedValue: unknown,
): Promise<VerifierFixture> {
  const value = persistedReleaseDocument(normalizedValue);
  const releaseDocumentBytes = canonicalBytes(value);
  const releaseDocumentSha256 = sha256(releaseDocumentBytes);
  const parsed = workshopReleaseDocumentPersistedSchema.safeParse(value);
  const registryAuthority = await createRegistrySnapshot(
    parsed.success ? normalizeWorkshopReleaseDocument(parsed.data) : fixture.releaseDocument,
    releaseDocumentBytes,
  );
  return {
    ...fixture,
    registrySnapshot: registryAuthority.transfer,
    plan: {
      ...fixture.plan,
      registry: registryAuthority.identity,
      evidence: fixture.plan.evidence.map((release) => ({
        ...release,
        releaseDocumentSha256,
      })),
      target: {
        ...fixture.plan.target,
        packages: fixture.plan.target.packages.map((pkg) => ({
          ...pkg,
          release: { ...pkg.release, releaseDocumentSha256 },
        })),
      },
    },
    transfer: {
      ...fixture.transfer,
      release: { ...fixture.transfer.release, releaseDocumentSha256 },
      releaseDocumentBytes,
    },
  };
}

const replacementEntryIds = [
  'entry_01890d57-02d8-7cc1-98a1-123456789abd',
  'entry_01890d57-02d8-7cc1-98a1-123456789abe',
] as const;
const replacementTargets = [
  { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' },
  { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.pool' },
] as const;
const replacementKinds = ['worldbook', 'regex'] as const;
const signedTextPatch = createTestTextPatch('5.6.0');
const replacementPatches = [
  [{ op: 'replace' as const, path: '/worldbook/content', value: 'Patched snow.' }],
  [{ op: 'replace' as const, path: '/replaceString', value: 'patched' }],
];

/**
 * A Manifest v4 and ReleaseDocument v4 with two
 * replacements of core entries, with or without one Worldbook addition, and
 * the plan V3 that installs it.
 */
async function createReplacementFixture(withAddition: boolean, owner?: VerifierFixture): Promise<VerifierFixture> {
  const contentVersion = 4;
  const edits = (index: number) => (withAddition || owner) && index === 0
    ? { textPatch: signedTextPatch }
    : { patch: replacementPatches[index] };
  const source = createDymodTestBuild();
  const targets = owner
    ? [{ packageId: owner.releaseDocument.package.id, entryId: dymodTestEntryId }, replacementTargets[1]]
    : replacementTargets;
  if (owner) {
    const { packageId, version, artifact } = owner.transfer.release;
    // The fixture shares this identity between its manifest and verification context.
    source.packageIdentity.id += '_lore';
    source.packageIdentity.name += '_lore';
    source.input.manifestPayloadSource.dependencies[packageId] = '*';
    source.options.verificationContext.trustedCatalog.packages.push({
      id: packageId, type: 'mod', availability: 'available', releases: [{
        version, contentVersion: 1, availability: 'available', artifactSha256: artifact.sha256, blobIds: [],
        dependencies: owner.releaseDocument.dependencies, conflicts: {}, entries: [],
      }],
    });
  }
  const additionSource = source.input.manifestPayloadSource.entries[dymodTestEntryId]!;
  const additionFile = source.input.files.find(({ path }) => path === additionSource.path)!;
  const additionContent = JSON.parse(new TextDecoder().decode(additionFile.bytes)) as WorkshopReleaseDocument['entries'][string];
  const replacementPath = (index: number) => (
    `${replacementKinds[index] === 'regex' ? 'regex' : 'worldbooks'}/${replacementEntryIds[index]}.json`
  );
  const built = await buildDymodArchive({
    manifestPayloadSource: {
      ...source.input.manifestPayloadSource,
      contentVersion,
      entries: {
        ...(withAddition ? { [dymodTestEntryId]: { ...additionSource, operation: 'add' } } : {}),
        ...Object.fromEntries(replacementEntryIds.map((entryId, index) => [entryId, {
          type: replacementKinds[index],
          operation: 'replace',
          path: replacementPath(index),
        }])),
      },
      ordering: {
        ...source.input.manifestPayloadSource.ordering,
        worldbookOrder: withAddition ? [dymodTestEntryId] : [],
      },
    },
    files: [
      ...(withAddition ? [additionFile] : []),
      ...replacementEntryIds.map((_entryId, index) => ({
        path: replacementPath(index),
        bytes: canonicalBytes({ target: targets[index], ...edits(index) }),
      })),
    ],
  } as unknown as BuildDymodArchiveInput, source.options);
  const artifact = {
    sha256: built.artifactSha256,
    byteLength: built.artifactBytes.byteLength,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  };
  const releaseDocument = {
    schemaVersion: 4,
    contentVersion,
    openingPresets: {},
    package: source.packageIdentity,
    summary: 'Snow',
    tags: ['story'],
    artifact,
    dependencies: source.input.manifestPayloadSource.dependencies,
    conflicts: {},
    entries: {
      ...(withAddition ? {
        [dymodTestEntryId]: {
          type: 'worldbook',
          operation: 'add',
          defaultEnabled: true,
          content: additionContent,
        },
      } : {}),
      ...Object.fromEntries(replacementEntryIds.map((entryId, index) => [entryId, {
        type: replacementKinds[index],
        operation: 'replace',
        target: targets[index],
        ...edits(index),
      }])),
    },
    ordering: {
      ...source.input.manifestPayloadSource.ordering,
      worldbookOrder: withAddition ? [dymodTestEntryId] : [],
    },
    readme: null,
    styles: {},
    assets: {},
  } as unknown as WorkshopReleaseDocument;
  const releaseDocumentBytes = canonicalBytes(releaseDocument);
  const release = {
    packageId: source.packageIdentity.id,
    version: source.packageIdentity.version,
    artifact,
    releaseDocumentSha256: sha256(releaseDocumentBytes),
  };
  const registryAuthority = await createRegistrySnapshot(releaseDocument, releaseDocumentBytes);
  const plan = workshopTavernApplyPlanSchemaV3.parse({
    kind: 'source-target',
    snapshotId: 'snapshot_fixture_0002',
    registry: registryAuthority.identity,
    evidence: [...owner?.plan.evidence ?? [], release],
    source: { packages: [], cardRegexes: [], primaryWorldbooks: [], cardScripts: [], replacements: [] },
    target: {
      packages: [...owner?.plan.target.packages ?? [], {
        release: {
          packageId: release.packageId,
          version: release.version,
          artifactSha256: release.artifact.sha256,
          releaseDocumentSha256: release.releaseDocumentSha256,
        },
        installationOwnership: 'manual',
        contentVersion,
        entries: withAddition ? [{
          entryId: dymodTestEntryId,
          kind: 'worldbook',
          enabled: true,
          body: { mode: 'restore-signed' },
        }] : [],
      }],
      cardRegexes: [],
      primaryWorldbooks: [],
      cardScripts: [],
      coreVersion: '5.6.0',
      replacements: replacementEntryIds.map((entryId, index) => ({
        target: targets[index],
        kind: replacementKinds[index],
        declarations: [{ packageId: release.packageId, version: release.version, entryId }],
        contentSha256: 'd'.repeat(64),
        write: 'reconcile',
      })),
    },
  });
  return {
    plan,
    registrySnapshot: registryAuthority.transfer,
    releaseDocument,
    transfer: { release, releaseDocumentBytes, artifactBytes: built.artifactBytes },
  };
}

describe('Scripts DYM transport verifier against Workshop artifacts', () => {
  let fixture: VerifierFixture;
  let assetFixture: VerifierFixture;
  let characterFixture: VerifierFixture;
  let coverFixture: VerifierFixture;
  let entryMarkdownFixture: VerifierFixture;
  let regexFixture: VerifierFixture;
  let orderedFixture: VerifierFixture;
  /** Shipped writers: release-keyed images under Manifest and ReleaseDocument v3 and v2. */
  let historicalAssetFixture: VerifierFixture;
  let historicalV2AssetFixture: VerifierFixture;
  let historicalFixture: VerifierFixture;

  beforeAll(async () => {
    const keyPair = await nativeSubtleForTest().generateKey(
      { name: 'Ed25519' },
      true,
      ['sign', 'verify'],
    );
    if (!('privateKey' in keyPair)) {
      throw new TypeError('Expected an Ed25519 key pair');
    }
    registrySnapshotPrivateKey = keyPair.privateKey;
    registrySnapshotPublicKeyValue = base64url(new Uint8Array(
      await nativeSubtleForTest().exportKey('raw', keyPair.publicKey),
    ));
    [
      fixture,
      assetFixture,
      characterFixture,
      coverFixture,
      entryMarkdownFixture,
      regexFixture,
      orderedFixture,
      historicalAssetFixture,
      historicalV2AssetFixture,
      historicalFixture,
    ] = await Promise.all([
      createVerifierFixture(),
      createVerifierFixture(1),
      createVerifierFixture(2, 'character'),
      createVerifierFixture(1, 'worldbook', 'package-cover'),
      createVerifierFixture(1, 'worldbook', 'entry-markdown'),
      createVerifierFixture(0, 'regex'),
      createVerifierFixture(0, 'worldbook', 'content', true),
      createVerifierFixture(1, 'worldbook', 'content', false, 'Snow Character', false, 0, 3),
      createVerifierFixture(1, 'worldbook', 'content', false, 'Snow Character', false, 0, 2),
      createVerifierFixture(0, 'worldbook', 'content', false, 'Snow Character', false, 0, 3),
    ]);
  });

  function decodeTransferDocument(candidate: VerifierFixture): Record<string, unknown> {
    return JSON.parse(new TextDecoder().decode(candidate.transfer.releaseDocumentBytes)) as Record<string, unknown>;
  }

  function verifyFixture(candidate: VerifierFixture) {
    return transportVerifier().verify({
      plan: candidate.plan,
      registrySnapshot: candidate.registrySnapshot,
      artifacts: [candidate.transfer],
    });
  }

  it('verifies a Manifest v4 release whose ReleaseDocument v4 names package-shared images', async () => {
    const asset = Object.values(assetFixture.releaseDocument.assets)[0];
    expect(assetFixture.releaseDocument.schemaVersion).toBe(4);
    expect(asset?.pathname).toBe(`packages/${dymodTestPackageRecordId}/assets/${asset?.sha256}.webp`);
    await expect(verifyFixture(assetFixture)).resolves.toMatchObject({ materials: [{}] });
  });

  it('still verifies shipped release-keyed v2 and v3 releases byte-for-byte', async () => {
    for (const historical of [historicalAssetFixture, historicalV2AssetFixture, historicalFixture]) {
      const document = decodeTransferDocument(historical);
      const asset = Object.values(historical.releaseDocument.assets)[0];
      if (asset !== undefined) {
        expect(asset.pathname).toBe(`packages/${dymodTestPackageRecordId}/releases/${historical.releaseDocument.package.version}/assets/${asset.sha256}.webp`);
      }
      expect(historical.releaseDocument.schemaVersion).toBe(3);
      expect([2, 3]).toContain(document.schemaVersion);
      await expect(verifyFixture(historical)).resolves.toMatchObject({ materials: [{}] });
    }
  });

  it('rejects a Manifest and ReleaseDocument that disagree on the image layout version', async () => {
    // Without images both layouts read the same, so only the version pairing can reject these.
    expect(fixture.releaseDocument.assets).toEqual({});
    expect(historicalFixture.releaseDocument.assets).toEqual({});
    await expect(verifyFixture(fixture)).resolves.toMatchObject({ materials: [{}] });
    await expect(verifyFixture(historicalFixture)).resolves.toMatchObject({ materials: [{}] });

    const v4ManifestV3Document = await withReleaseDocument(fixture, { ...fixture.releaseDocument, schemaVersion: 3 });
    const v3ManifestV4Document = await withReleaseDocument(historicalFixture, { ...historicalFixture.releaseDocument, schemaVersion: 4 });
    for (const mixed of [v4ManifestV3Document, v3ManifestV4Document]) {
      await expect(verifyFixture(mixed)).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    }
  });

  it('admits each image layout only in the ReleaseDocument version that names it', () => {
    const current = assetFixture.releaseDocument;
    const historical = historicalAssetFixture.releaseDocument;
    const [currentAssetId, currentAsset] = Object.entries(current.assets)[0] ?? [];
    const [historicalAssetId, historicalAsset] = Object.entries(historical.assets)[0] ?? [];
    if (!currentAssetId || !currentAsset || !historicalAssetId || !historicalAsset) throw new TypeError('Expected image fixtures');
    const withPathname = (document: WorkshopReleaseDocument, assetId: string, pathname: string) => ({
      ...document,
      assets: { ...document.assets, [assetId]: { ...document.assets[assetId]!, pathname } },
    });
    const releaseKeyed = `packages/${dymodTestPackageRecordId}/releases/${current.package.version}/assets/${currentAsset.sha256}.webp`;
    const packageShared = `packages/${dymodTestPackageRecordId}/assets/${historicalAsset.sha256}.webp`;

    expect(workshopReleaseDocumentSchemaV4.safeParse(persistedReleaseDocument(current)).success).toBe(true);
    expect(workshopReleaseDocumentPersistedSchema.safeParse(persistedReleaseDocument(current)).success).toBe(true);
    expect(workshopReleaseDocumentPersistedSchema.safeParse(persistedReleaseDocument(historical)).success).toBe(true);
    for (const rejected of [
      withPathname(current, currentAssetId, releaseKeyed),
      withPathname(current, currentAssetId, `packages/${dymodTestPackageRecordId}/assets/${'f'.repeat(64)}.webp`),
      withPathname(current, currentAssetId, `packages/${dymodTestPackageRecordId.toUpperCase()}/assets/${currentAsset.sha256}.webp`),
      withPathname(current, currentAssetId, `packages/${dymodTestPackageRecordId}/drafts/${currentAsset.sha256}.webp`),
      withPathname(historical, historicalAssetId, packageShared),
      { ...current, schemaVersion: 3 },
      { ...historical, schemaVersion: 4 },
    ]) {
      expect(workshopReleaseDocumentPersistedSchema.safeParse(persistedReleaseDocument(rejected)).success).toBe(false);
    }
  });

  it('normalizes ReleaseDocument v4 as 4 and every release-keyed version as 3', () => {
    const v2 = decodeTransferDocument(historicalV2AssetFixture);
    const { openingPresets: _openingPresets, ordering: v2Ordering, ...v2Rest } = v2 as { openingPresets: unknown; ordering: Record<string, unknown> };
    const { openingPresetOrder: _openingPresetOrder, ...v1Ordering } = v2Ordering;
    const v1 = { ...v2Rest, schemaVersion: 1, ordering: v1Ordering };
    for (const [document, schemaVersion] of [
      [decodeTransferDocument(assetFixture), 4],
      [decodeTransferDocument(historicalAssetFixture), 3],
      [v2, 3],
      [v1, 3],
    ] as const) {
      const normalized = normalizeWorkshopReleaseDocument(workshopReleaseDocumentPersistedSchema.parse(document));
      expect(normalized.schemaVersion).toBe(schemaVersion);
    }
    expect(normalizeWorkshopReleaseDocument(workshopReleaseDocumentPersistedSchema.parse(v1)).contentVersion).toBe(1);
  });

  it.each(['registry-snapshot', 'artifacts'] as const)(
    'verifies through the Ed25519 fallback when the browser rejects the algorithm at %s',
    async (stage) => {
      const original = nativeSubtleForTest().importKey.bind(nativeSubtleForTest());
      const unsupportedKey = stage === 'registry-snapshot'
        ? registrySnapshotPublicKeyValue
        : rawPublicKey;
      const spy = vi.spyOn(nativeSubtleForTest(), 'importKey').mockImplementation((...args) => {
        if (matchesRawKey(args[0], args[1], unsupportedKey)) {
          return Promise.reject(new DOMException('Algorithm: Unrecognized name', 'NotSupportedError'));
        }
        return original(...args);
      });
      try {
        await expect(transportVerifier().verify({
          plan: fixture.plan,
          registrySnapshot: fixture.registrySnapshot,
          artifacts: [fixture.transfer],
        })).resolves.toMatchObject({ materials: [{}] });
      } finally {
        spy.mockRestore();
      }
    },
  );

  it.each(['registry-snapshot', 'artifacts'] as const)(
    'preserves a native crypto failure and its cause at %s',
    async (stage) => {
      const original = nativeSubtleForTest().importKey.bind(nativeSubtleForTest());
      const unsupported = new DOMException('private browser detail', 'OperationError');
      const unavailableKey = stage === 'registry-snapshot'
        ? registrySnapshotPublicKeyValue
        : rawPublicKey;
      const spy = vi.spyOn(nativeSubtleForTest(), 'importKey').mockImplementation((...args) => {
        if (matchesRawKey(args[0], args[1], unavailableKey)) {
          return Promise.reject(unsupported);
        }
        return original(...args);
      });
      try {
        await expect(transportVerifier().verify({
          plan: fixture.plan,
          registrySnapshot: fixture.registrySnapshot,
          artifacts: [fixture.transfer],
        })).rejects.toMatchObject({
          reason: 'CRYPTO_OPERATION_FAILED',
          algorithm: 'Ed25519',
          operation: 'import-key',
          stage,
          cause: { cause: unsupported },
        });
      } finally {
        spy.mockRestore();
      }
    },
  );

  it('returns exact ordered material derived only from the signed release', async () => {
    const verifier = transportVerifier();
    const verified = await verifier.verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    });
    const { materials } = verified;

    expect(verified.registry).toEqual({
      identity: fixture.plan.registry,
      validFromEpochMilliseconds: Date.parse('2026-08-24T00:00:00.000Z'),
      expiresAtEpochMilliseconds: Date.parse('2026-08-31T00:00:00.000Z'),
      releases: [fixture.plan.evidence[0]],
    });
    expect(verified.registry.identity).not.toBe(fixture.plan.registry);
    expect(verified.registry.releases[0])
      .not.toBe(fixture.plan.evidence[0]);
    expect(materials[0]!.release).toBe(verified.registry.releases[0]);
    expect(materials[0]!.release).not.toBe(fixture.transfer.release);

    expect(materials).toEqual([{
      release: fixture.transfer.release,
      package: fixture.releaseDocument.package,
      entries: [{
        entryId: dymodTestEntryId,
        kind: 'worldbook',
        defaultEnabled: true,
        content: addedContent(fixture.releaseDocument),
      }],
      replacements: [],
    }]);

    const { materials: regexMaterials } = await verifier.verify({
      plan: regexFixture.plan,
      registrySnapshot: regexFixture.registrySnapshot,
      artifacts: [regexFixture.transfer],
    });
    expect(regexMaterials[0]?.entries[0]).toMatchObject({
      entryId: dymodTestEntryId,
      kind: 'regex',
      content: addedContent(regexFixture.releaseDocument),
    });
  });

  it('accepts a signed package whose only image is its explicit cover', async () => {
    await expect(transportVerifier().verify({
      plan: coverFixture.plan,
      registrySnapshot: coverFixture.registrySnapshot,
      artifacts: [coverFixture.transfer],
    })).resolves.toMatchObject({ materials: [{}] });
  });

  it('accepts raw HTML and an asset referenced only by entry Markdown', async () => {
    const verified = await transportVerifier().verify({
      plan: entryMarkdownFixture.plan,
      registrySnapshot: entryMarkdownFixture.registrySnapshot,
      artifacts: [entryMarkdownFixture.transfer],
    });

    expect(verified.materials[0]?.entries[0]?.content).toMatchObject({
      worldbook: {
        content: expect.stringContaining(
          '<context data-origin="author">Snow falls.</context>',
        ),
      },
    });
  });

  it('requires an exact transfer for restore-signed bodies', async () => {
    await expect(transportVerifier().verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'artifacts',
    });
  });

  it('independently verifies signed evidence for a source-only Regex', async () => {
    const selected = regexFixture.plan.target.packages[0]!;
    const plan = workshopTavernApplyPlanSchemaV3.parse({
      ...regexFixture.plan,
      source: {
        ...regexFixture.plan.source,
        packages: [{
          release: selected.release,
          contentVersion: selected.contentVersion,
          entries: selected.entries.map(({ body: _body, ...entry }) => entry),
        }],
      },
      target: { ...regexFixture.plan.target, packages: [] },
    });

    await expect(transportVerifier().verify({
      plan,
      registrySnapshot: regexFixture.registrySnapshot,
      artifacts: [],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'artifacts',
    });
    await expect(transportVerifier().verify({
      plan,
      registrySnapshot: regexFixture.registrySnapshot,
      artifacts: [regexFixture.transfer],
    })).resolves.toMatchObject({
      registry: { releases: [regexFixture.plan.evidence[0]] },
      materials: [{ entries: [{ kind: 'regex' }] }],
    });
  });

  it('verifies a partial source inventory against the complete signed release', async () => {
    const selected = orderedFixture.plan.target.packages[0]!;
    const plan = workshopTavernApplyPlanSchemaV3.parse({
      ...orderedFixture.plan,
      source: {
        ...orderedFixture.plan.source,
        packages: [{
          release: selected.release,
          contentVersion: selected.contentVersion,
          entries: selected.entries.slice(0, 1).map(({
            body: _body,
            ...entry
          }) => entry),
        }],
      },
      target: { ...orderedFixture.plan.target, packages: [] },
    });

    await expect(transportVerifier().verify({
      plan,
      registrySnapshot: orderedFixture.registrySnapshot,
      artifacts: [orderedFixture.transfer],
    })).resolves.toMatchObject({
      materials: [{
        entries: [
          { entryId: dymodTestEntryId },
          { entryId: secondEntryId },
        ],
      }],
    });
  });

  function preservationPlan() {
    const plan = structuredClone(fixture.plan);
    plan.source.packages = plan.target.packages.map((pkg) => ({
      release: pkg.release,
      contentVersion: pkg.contentVersion,
      entries: pkg.entries.map(({ body: _body, ...entry }) => entry),
    }));
    plan.target.packages[0]!.entries[0]!.body.mode = 'preserve-current';
    plan.evidence = [];
    return plan;
  }

  it('checks explicit exclusions against the DLCs offered on the selected card', async () => {
    const plan = preservationPlan();
    const verify = (coreVersion: string) => transportVerifier().verify({
      plan: {
        ...plan,
        target: {
          ...plan.target, packages: [], coreVersion, installedBuiltinDlcs: [],
          excludedBuiltinDlcs: ['dlc:daoyuan.qiyue_statusbar'],
        },
      },
      registrySnapshot: fixture.registrySnapshot, artifacts: [],
    });
    await expect(verify('5.7.1')).resolves.toMatchObject({ materials: [] });
    await expect(verify('5.6.0')).rejects.toMatchObject({ reason: 'builtin-dlc-not-offered' });
  });

  it('checks a retained Mod against recorded DLCs during package-only recovery', async () => {
    const dlc = builtinDlcs[0]!;
    const index = JSON.parse(new TextDecoder().decode(fixture.registrySnapshot.indexBytes));
    index.packages[0].releases[0].dependencies = { [dlc.packageId]: dlc.version };
    index.packages[0].releases[0].counts.dependencies = 1;
    const indexBytes = (await encodeVerifiedRegistryIndex(decodeRegistryIndexWire(index))).identity.bytes;
    const registrySnapshot = await bindRegistryIndexBytes(fixture.registrySnapshot, indexBytes);
    const plan = preservationPlan();
    plan.registry.indexSha256 = sha256(indexBytes);
    const retained = plan.source.packages[0]!;
    const removed = { ...retained.release, packageId: 'mod:publisher.removed' };
    const releases = new Map([retained.release, removed].map(release => [release.packageId, release]));
    const verify = (installedBuiltinDlcs: string[]) => transportVerifier().verify({
      plan: workshopTavernVerificationPlan({ ...plan, source: { ...plan.source, installedBuiltinDlcs, coreVersion: dlc.version } }, releases, dlc.version),
      registrySnapshot, artifacts: [],
    });
    await expect(verify([dlc.packageId])).resolves.toMatchObject({ materials: [] });
    await expect(verify([])).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

  it('requires Registry authority but no artifact for preserve-current', async () => {
    const plan = preservationPlan();

    await expect(transportVerifier(null).verify({
      plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'registry-snapshot',
    });
    const preserved = await transportVerifier().verify({
      plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [],
    });
    expect(preserved).toMatchObject({
      registry: { releases: [] },
      materials: [],
    });
    await expect(transportVerifier(
      registry(),
      preserved.registry.validFromEpochMilliseconds,
    ).verify({
      plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [],
    })).resolves.toMatchObject({ materials: [] });
  });

  it('verifies source-only Registry authority while rejecting extra material', async () => {
    const selected = fixture.plan.target.packages[0]!;
    const removalPlan = workshopTavernApplyPlanSchemaV3.parse({
      ...fixture.plan,
      evidence: [],
      source: {
        ...fixture.plan.source,
        packages: [{
          release: selected.release,
          contentVersion: selected.contentVersion,
          entries: selected.entries.map(({ body: _body, ...entry }) => entry),
        }],
      },
      target: { ...fixture.plan.target, packages: [] },
    });

    await expect(transportVerifier().verify({
      plan: removalPlan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [],
    })).resolves.toMatchObject({
      registry: {
        identity: fixture.plan.registry,
        releases: [],
      },
      materials: [],
    });
    await expect(transportVerifier().verify({
      plan: removalPlan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'artifacts',
    });
  });

  it('returns signed script material for a plan V2 that names the script entry', async () => {
    const scripted = await createVerifierFixture(0, 'worldbook', 'content', false, 'Snow Character', true);
    expect(scripted.releaseDocument.entries[scriptEntryId]?.type).toBe('script');
    const { materials } = await transportVerifier().verify({
      plan: scripted.plan,
      registrySnapshot: scripted.registrySnapshot,
      artifacts: [scripted.transfer],
    });
    expect(materials[0]?.entries.map(({ entryId, kind }) => ({ entryId, kind }))).toEqual([
      { entryId: dymodTestEntryId, kind: 'worldbook' },
      { entryId: scriptEntryId, kind: 'script' },
    ]);
    expect(materials[0]?.entries[1]).toEqual({
      entryId: scriptEntryId,
      kind: 'script',
      defaultEnabled: scriptContent.enabled,
      content: scriptContent,
    });
    // A target that leaves the script out is never the complete signed
    // release, so verification stops before any apply.
    const scriptless = structuredClone(scripted.plan);
    scriptless.target.packages[0]!.entries = scriptless.target.packages[0]!.entries
      .filter(({ kind }) => kind !== 'script');
    await expect(transportVerifier().verify({
      plan: scriptless,
      registrySnapshot: scripted.registrySnapshot,
      artifacts: [scripted.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

  it('verifies and returns a script above the shipped 1 MiB entry limit for installation', async () => {
    // The shipped limits were 1 MiB per entry and 16 MiB per artifact.
    const paddingBytes = 3 * 1024 * 1024;
    const large = await createVerifierFixture(0, 'worldbook', 'content', false, 'Snow Character', true, paddingBytes);
    expect(large.transfer.artifactBytes.byteLength).toBeGreaterThan(paddingBytes);
    expect(large.releaseDocument.entries[scriptEntryId]?.type).toBe('script');
    const { materials } = await transportVerifier().verify({
      plan: large.plan,
      registrySnapshot: large.registrySnapshot,
      artifacts: [large.transfer],
    });
    const script = materials[0]?.entries.find(({ entryId }) => entryId === scriptEntryId);
    expect(script).toMatchObject({ kind: 'script', content: { name: scriptContent.name } });
    expect(script?.kind === 'script' ? script.content.content.length : 0)
      .toBe(scriptContent.content.length + '\n// '.length + paddingBytes);
  });

  it('requires each plan package to name its signed entry-content version', async () => {
    // The fixture's entries exist at both versions, so only the tag differs.
    const retagged = structuredClone(fixture.plan);
    retagged.target.packages[0]!.contentVersion = fixture.releaseDocument.contentVersion === 1 ? 2 : 1;
    await expect(transportVerifier().verify({
      plan: retagged,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED', stage: 'artifacts' });
    await expect(transportVerifier().verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    })).resolves.toMatchObject({ materials: [{}] });
  });

  it.each([2, 4])('verifies selected Release membership in signed Registry Index v%s bytes', async (version) => {
    const authority = await createRegistrySnapshot(
      fixture.releaseDocument,
      fixture.transfer.releaseDocumentBytes,
    );
    const plan = structuredClone(fixture.plan);
    plan.registry = authority.identity;
    let registrySnapshot = authority.transfer;
    if (version === 4) {
      const historicalWire: unknown = JSON.parse(new TextDecoder().decode(registrySnapshot.indexBytes));
      const compactBytes = (await encodeVerifiedRegistryIndex(decodeRegistryIndexWire(historicalWire))).identity.bytes;
      registrySnapshot = await bindRegistryIndexBytes(registrySnapshot, compactBytes);
      plan.registry = { ...plan.registry, indexSha256: sha256(compactBytes) };
    }

    await expect(transportVerifier().verify({
      plan,
      registrySnapshot,
      artifacts: [fixture.transfer],
    })).resolves.toMatchObject({
      registry: { identity: plan.registry },
      materials: [{}],
    });
  });

  it('verifies selected Release membership in a signed Registry Index v6 whose thumbnail is package-shared', async () => {
    const authority = await createRegistrySnapshot(
      fixture.releaseDocument,
      fixture.transfer.releaseDocumentBytes,
    );
    const thumbnailSha256 = 'e'.repeat(64);
    const current = decodeRegistryIndexWire(JSON.parse(new TextDecoder().decode(authority.transfer.indexBytes)) as unknown);
    const withThumbnail = {
      ...current,
      packages: current.packages.map((pkg) => (pkg.availability === 'withdrawn' ? pkg : {
        ...pkg,
        releases: pkg.releases.map((release) => ({
          ...release,
          thumbnail: {
            pathname: `packages/${dymodTestPackageRecordId}/assets/${thumbnailSha256}.webp`,
            sha256: thumbnailSha256,
            byteLength: 128,
            mediaType: 'image/webp' as const,
            width: 64,
            height: 64,
            blurDataURL: 'data:image/webp;base64,AAAA',
          },
        })),
      })),
    } as typeof current;
    const encoded = await encodeVerifiedRegistryIndex(withThumbnail);
    expect(encoded.sourceSchemaVersion).toBe(6);
    const indexBytes = encoded.identity.bytes;
    const registrySnapshot = await bindRegistryIndexBytes(authority.transfer, indexBytes);
    const plan = structuredClone(fixture.plan);
    plan.registry = { ...authority.identity, indexSha256: sha256(indexBytes) };

    await expect(transportVerifier().verify({
      plan,
      registrySnapshot,
      artifacts: [fixture.transfer],
    })).resolves.toMatchObject({
      registry: { identity: plan.registry },
      materials: [{}],
    });
  });

  it('rejects tampered Registry authority before zero-artifact preservation', async () => {
    const preservePlan = preservationPlan();
    const descriptor = decodeRegistryDescriptor(
      fixture.registrySnapshot.descriptorBytes,
    );
    const badSignatureDescriptor = {
      ...descriptor,
      signature: {
        ...descriptor.signature,
        value: `${descriptor.signature.value[0] === 'A' ? 'B' : 'A'}`
          + descriptor.signature.value.slice(1),
      },
    };
    const changedIndexBytes = Uint8Array.from(fixture.registrySnapshot.indexBytes);
    changedIndexBytes[changedIndexBytes.byteLength - 1]! ^= 0x01;
    const paddedIndexBytes = encoder.encode(
      `${new TextDecoder().decode(fixture.registrySnapshot.indexBytes)}\n`,
    );
    const expiredDescriptorBytes = await signRegistryDescriptor({
      ...descriptor,
      createdAt: '2026-08-01T00:00:00.000Z',
      expiresAt: '2026-08-08T00:00:00.000Z',
      signature: { ...descriptor.signature, value: 'A'.repeat(86) },
    });
    const notYetValidDescriptorBytes = await signRegistryDescriptor({
      ...descriptor,
      createdAt: '2026-08-25T00:00:00.000Z',
      expiresAt: '2026-09-01T00:00:00.000Z',
      signature: { ...descriptor.signature, value: 'A'.repeat(86) },
    });
    const wrongLengthDescriptorBytes = await signRegistryDescriptor({
      ...descriptor,
      indexByteLength: descriptor.indexByteLength + 1,
      signature: { ...descriptor.signature, value: 'A'.repeat(86) },
    });
    const generationPlan = structuredClone(preservePlan);
    generationPlan.registry.generation = '2';
    const indexHashPlan = structuredClone(preservePlan);
    indexHashPlan.registry.indexSha256 = 'f'.repeat(64);
    const paddedPlan = structuredClone(preservePlan);
    paddedPlan.registry.indexSha256 = sha256(paddedIndexBytes);

    const cases = [
      ['descriptor signature', 'signature-mismatch', 'installation.registry.descriptor-signature', preservePlan, {
        ...fixture.registrySnapshot,
        descriptorBytes: canonicalBytes(badSignatureDescriptor),
      }],
      ['descriptor generation', 'snapshot-identity-mismatch', 'installation.registry.snapshot-identity', generationPlan, fixture.registrySnapshot],
      ['declared Index SHA-256', 'snapshot-identity-mismatch', 'installation.registry.snapshot-identity', indexHashPlan, fixture.registrySnapshot],
      ['Index hash', 'digest-mismatch', 'installation.registry.snapshot-identity', preservePlan, {
        ...fixture.registrySnapshot,
        indexBytes: changedIndexBytes,
      }],
      ['Index byte length', 'byte-length-mismatch', 'installation.registry.snapshot-identity', preservePlan, {
        ...fixture.registrySnapshot,
        descriptorBytes: wrongLengthDescriptorBytes,
      }],
      ['Index canonical bytes', 'not-canonical', undefined, paddedPlan, await bindRegistryIndexBytes(
        fixture.registrySnapshot,
        paddedIndexBytes,
      )],
      ['expired descriptor', 'snapshot-outside-validity', 'installation.registry.snapshot-identity', preservePlan, {
        ...fixture.registrySnapshot,
        descriptorBytes: expiredDescriptorBytes,
      }],
      ['not-yet-valid descriptor', 'snapshot-outside-validity', 'installation.registry.snapshot-identity', preservePlan, {
        ...fixture.registrySnapshot,
        descriptorBytes: notYetValidDescriptorBytes,
      }],
    ] as const;

    for (const [label, reason, ruleId, plan, registrySnapshot] of cases) {
      await expect(transportVerifier().verify({
        plan,
        registrySnapshot,
        artifacts: [],
      }), label).rejects.toMatchObject({
        code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
        stage: 'registry-snapshot',
        reason,
        ruleId,
      });
    }
    await expect(transportVerifier(
      registry(),
      Date.parse(descriptor.expiresAt),
    ).verify({
      plan: preservePlan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'registry-snapshot',
    });
  });

  it('keeps Registry rejection ahead of malformed artifact decoding', async () => {
    const descriptor = decodeRegistryDescriptor(
      fixture.registrySnapshot.descriptorBytes,
    );
    const artifacts = [{ ...fixture.transfer, artifactBytes: new Uint8Array() }];
    const registrySnapshot = {
      ...fixture.registrySnapshot,
      descriptorBytes: canonicalBytes({
        ...descriptor,
        signature: { ...descriptor.signature, value: 'A'.repeat(86) },
      }),
    };

    await expect(transportVerifier().verify({
      plan: fixture.plan,
      registrySnapshot,
      artifacts,
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'registry-snapshot',
    });
    await expect(transportVerifier().verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts,
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'artifacts',
    });
  });

  it('rejects a signed Index whose selected Release identity is different', async () => {
    const otherReleaseDocument = {
      ...fixture.releaseDocument,
      artifact: {
        ...fixture.releaseDocument.artifact,
        sha256: 'f'.repeat(64),
      },
    };
    const authority = await createRegistrySnapshot(
      otherReleaseDocument,
      fixture.transfer.releaseDocumentBytes,
    );
    const plan = structuredClone(fixture.plan);
    plan.registry = authority.identity;
    plan.target.packages[0]!.entries[0]!.body.mode = 'preserve-current';

    await expect(transportVerifier().verify({
      plan,
      registrySnapshot: authority.transfer,
      artifacts: [],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'registry-snapshot',
    });
  });

  it('rejects duplicate and foreign transfer keys before materialization', async () => {
    const verifier = transportVerifier();
    await expect(verifier.verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer, fixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });

    const foreign = structuredClone(fixture.transfer);
    foreign.release.packageId = 'mod:foreign.example';
    await expect(verifier.verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [foreign],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

  it('rejects the wrong trust domain or public key', async () => {
    const wrongKey = structuredClone(registry());
    wrongKey.data.keys[dymodTestSigningKeyId]!.value =
      `A${rawPublicKey.slice(1)}`;

    await expect(transportVerifier(registry('production')).verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    await expect(transportVerifier(wrongKey).verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'artifacts',
    });
  });

  it('accepts current ReleaseDocuments and rejects non-canonical or future ones', async () => {
    const text = new TextDecoder().decode(fixture.transfer.releaseDocumentBytes);
    const paddedBytes = encoder.encode(`${text}\n`);
    const paddedHash = sha256(paddedBytes);
    const padded = {
      ...fixture,
      plan: {
        ...fixture.plan,
        evidence: fixture.plan.evidence.map((release) => ({
          ...release,
          releaseDocumentSha256: paddedHash,
        })),
        target: {
          ...fixture.plan.target,
          packages: fixture.plan.target.packages.map((pkg) => ({
            ...pkg,
            release: { ...pkg.release, releaseDocumentSha256: paddedHash },
          })),
        },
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
    const future = await withReleaseDocument(fixture, {
      ...fixture.releaseDocument,
      schemaVersion: 5,
    });
    const verifier = transportVerifier();

    await expect(verifier.verify({
      plan: padded.plan,
      registrySnapshot: padded.registrySnapshot,
      artifacts: [padded.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    await expect(verifier.verify({
      plan: future.plan,
      registrySnapshot: future.registrySnapshot,
      artifacts: [future.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    await expect(verifier.verify({
      plan: assetFixture.plan,
      registrySnapshot: assetFixture.registrySnapshot,
      artifacts: [assetFixture.transfer],
    })).resolves.toMatchObject({ materials: [{}] });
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
    const removedProfileFixture = await withReleaseDocument(
      assetFixture,
      removedProfileDocument,
    );

    expect(workshopReleaseDocumentPersistedSchema.safeParse(
      persistedReleaseDocument(removedProfileDocument),
    ).success).toBe(false);
    await expect(transportVerifier().verify({
      plan: removedProfileFixture.plan,
      registrySnapshot: removedProfileFixture.registrySnapshot,
      artifacts: [removedProfileFixture.transfer],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'artifacts',
    });
  });

  it.each([
    ['an edge over the normalized cap', { width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 }],
    ['bytes over the normalized cap', { byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1 }],
    ['a Blob ID its SHA-256 does not name', { blobId: `sha256:${'0'.repeat(64)}` }],
  ])('rejects a ReleaseDocument image with %s when decoding it', async (_case, change) => {
    const releaseDocument = structuredClone(assetFixture.releaseDocument);
    const [assetId, asset] = Object.entries(releaseDocument.assets)[0] ?? [];
    if (assetId === undefined || asset === undefined) {
      throw new TypeError('Expected image asset fixture');
    }
    const invalidDocument: unknown = {
      ...releaseDocument,
      assets: { ...releaseDocument.assets, [assetId]: { ...asset, ...change } },
    };
    const invalidFixture = await withReleaseDocument(assetFixture, invalidDocument);

    expect(workshopReleaseDocumentPersistedSchema.safeParse(persistedReleaseDocument(invalidDocument)).success)
      .toBe(false);
    await expect(transportVerifier().verify({
      plan: invalidFixture.plan,
      registrySnapshot: invalidFixture.registrySnapshot,
      artifacts: [invalidFixture.transfer],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'artifacts',
    });
  });

  it('rejects release asset pathname identity drift without inventing Registry identity', async () => {
    const otherPackage = '019b1022-8a8e-7a86-96e8-3d458ac37f09';
    for (const [source, drift] of [
      [assetFixture, (pathname: string, version: string, sha: string) => [
        `packages/${dymodTestPackageRecordId}/releases/${version}/assets/${sha}.webp`,
        pathname.replace(/^packages\/[0-9a-f-]+\//u, `packages/${otherPackage}/`),
      ]],
      [historicalAssetFixture, (pathname: string, version: string, sha: string) => [
        pathname.replace(`/releases/${version}/`, '/releases/9.0.0/'),
        pathname.replace(/^packages\/[0-9a-f-]+\//u, `packages/${otherPackage}/`),
        `packages/${dymodTestPackageRecordId}/assets/${sha}.webp`,
      ]],
    ] as const) {
      const releaseDocument = structuredClone(source.releaseDocument);
      const assetId = Object.keys(releaseDocument.assets)[0];
      const asset = assetId === undefined ? undefined : releaseDocument.assets[assetId];
      if (!assetId || !asset) throw new TypeError('Expected image asset fixture');

      for (const pathname of drift(asset.pathname, releaseDocument.package.version, asset.sha256)) {
        expect(pathname).not.toBe(asset.pathname);
        const drifted = await withReleaseDocument(source, {
          ...releaseDocument,
          assets: {
            ...releaseDocument.assets,
            [assetId]: { ...asset, pathname },
          },
        });
        await expect(transportVerifier().verify({
          plan: drifted.plan,
          registrySnapshot: drifted.registrySnapshot,
          artifacts: [drifted.transfer],
        })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
      }
    }
  });

  it('rejects plan entry order, count, or kind drift from the signed release', async () => {
    const verifier = transportVerifier();
    const { materials: exact } = await verifier.verify({
      plan: orderedFixture.plan,
      registrySnapshot: orderedFixture.registrySnapshot,
      artifacts: [orderedFixture.transfer],
    });
    expect(exact[0]?.entries.map(({ entryId }) => entryId)).toEqual([
      dymodTestEntryId,
      secondEntryId,
    ]);

    const reversed = structuredClone(orderedFixture.plan);
    reversed.target.packages[0]!.entries.reverse();
    await expect(verifier.verify({
      plan: reversed,
      registrySnapshot: orderedFixture.registrySnapshot,
      artifacts: [orderedFixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });

    const missing = structuredClone(orderedFixture.plan);
    missing.target.packages[0]!.entries.pop();
    await expect(verifier.verify({
      plan: missing,
      registrySnapshot: orderedFixture.registrySnapshot,
      artifacts: [orderedFixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });

    const wrongKind = structuredClone(orderedFixture.plan);
    wrongKind.target.packages[0]!.entries[0]!.kind = 'character';
    await expect(verifier.verify({
      plan: wrongKind,
      registrySnapshot: orderedFixture.registrySnapshot,
      artifacts: [orderedFixture.transfer],
    })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
  });

  it('keeps Character metadata and content in verified material, not the plan', async () => {
    const { materials } = await transportVerifier().verify({
      plan: characterFixture.plan,
      registrySnapshot: characterFixture.registrySnapshot,
      artifacts: [characterFixture.transfer],
    });

    expect(materials[0]?.entries[0]).toEqual({
      entryId: dymodTestEntryId,
      kind: 'character',
      defaultEnabled: true,
      content: addedContent(characterFixture.releaseDocument),
    });
  });

  it.each([
    '扩展角色:姜梦',
    '角色详情：姜梦',
    '姜_梦',
  ])('preserves historical Character name "%s" in verified material', async (
    displayName,
  ) => {
    const published = await createVerifierFixture(
      0,
      'character',
      'content',
      false,
      displayName,
    );
    const { materials } = await transportVerifier().verify({
      plan: published.plan,
      registrySnapshot: published.registrySnapshot,
      artifacts: [published.transfer],
    });

    expect(materials[0]?.entries[0]).toMatchObject({
      entryId: dymodTestEntryId,
      kind: 'character',
      content: { displayName },
    });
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
      if (
        entry === undefined || isWorkshopReplacementEntry(entry)
        || entry.type === 'regex' || entry.type === 'script' || entry.content.images[0] === undefined
      ) {
        throw new TypeError('Expected entity image fixture');
      }
      entry.content.images[0].url = 'https://evil.example/outside.webp';
      const forged = await withReleaseDocument(exact, releaseDocument);

      await expect(transportVerifier().verify({
        plan: forged.plan,
        registrySnapshot: forged.registrySnapshot,
        artifacts: [forged.transfer],
      })).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    },
  );

  describe('replacement releases', () => {
    let patchOnly: VerifierFixture;
    let mixed: VerifierFixture;

    beforeAll(async () => {
      [patchOnly, mixed] = await Promise.all([
        createReplacementFixture(false),
        createReplacementFixture(true),
      ]);
    });

    const expectedReplacements = (byLine = false) => replacementEntryIds.map((entryId, index) => ({
      entryId,
      kind: replacementKinds[index],
      target: replacementTargets[index],
      ...(byLine && index === 0 ? { textPatch: signedTextPatch } : { patch: replacementPatches[index] }),
    }));

    // An owner release and a provider that patches its text, signed into one
    // Index that also lists the owner's yanked text base.
    async function ownerAndProvider() {
      const provider = await createReplacementFixture(false, fixture);
      const readIndex = (release: VerifierFixture) =>
        registryIndexWireSchemaV2.parse(JSON.parse(new TextDecoder().decode(release.registrySnapshot.indexBytes)));
      const index = readIndex(fixture);
      const owner = index.packages[0]!;
      if (owner.availability === 'withdrawn') throw new TypeError('Expected a published owner');
      const original = owner.releases[0]!;
      const version = signedTextPatch.baseVersion;
      const originalBody = (content: string) => canonicalBytes({
        ...fixture.releaseDocument, contentVersion: 4, package: { ...fixture.releaseDocument.package, version },
        entries: { [dymodTestEntryId]: {
          type: 'worldbook', operation: 'add', defaultEnabled: true,
          content: { displayName: 'Snow', worldbook: { ...createDymodTestWorldbook(), content }, images: [] },
        } },
      });
      const historical = originalBody(testTextBody);
      owner.releases.unshift({
        ...original, version, availability: 'yanked', releaseDocument: {
          ...original.releaseDocument, sha256: sha256(historical), byteLength: historical.length,
          pathname: original.releaseDocument.pathname.replace('/1.0.0/', '/' + version + '/'),
        },
      });
      index.packages.push(...readIndex(provider).packages);
      const registrySnapshot = await bindRegistryIndexBytes(fixture.registrySnapshot, canonicalBytes(index));
      return {
        provider, registrySnapshot, originalBody, historical,
        plan: { ...provider.plan, registry: { ...provider.plan.registry, indexSha256: sha256(registrySnapshot.indexBytes) } },
        historicalDocument: (bytes: Uint8Array) => ({ packageId: owner.packageId, version, bytes }),
      };
    }

    it('admits an Index-bound yanked inventory only on the removal side', async () => {
      const { registrySnapshot, historical, plan, historicalDocument } = await ownerAndProvider();
      const { packageId, version } = historicalDocument(historical);
      const source = {
        release: { ...fixture.plan.target.packages[0]!.release, packageId, version, releaseDocumentSha256: sha256(historical) },
        contentVersion: 4 as const, entries: [{ entryId: dymodTestEntryId, kind: 'worldbook' as const, enabled: true }],
      };
      const verify = (bytes: Uint8Array, retained = false) => transportVerifier().verify({
        registrySnapshot, artifacts: [], historicalDocuments: [historicalDocument(bytes)],
        plan: {
          ...fixture.plan, registry: plan.registry, evidence: [],
          source: { ...fixture.plan.source, packages: [source] },
          target: { ...fixture.plan.target, packages: retained ? [{
            ...source, installationOwnership: 'manual',
            entries: source.entries.map(entry => ({ ...entry, body: { mode: 'preserve-current' } })),
          }] : [] },
        },
      });
      const result = await verify(historical);
      expect(result.materials).toEqual([]);
      expect(result.removalSources?.size).toBe(1);
      await expect(verify(historical, true)).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
      const altered = Uint8Array.from(historical);
      altered[0] = 0;
      await expect(verify(altered)).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    });

    it('authenticates a yanked text base separately from both installed artifacts and rejects substituted bytes', async () => {
      const { provider, registrySnapshot, originalBody, historical, plan, historicalDocument } = await ownerAndProvider();
      const verify = (bytes: Uint8Array) => transportVerifier().verify({
        registrySnapshot, artifacts: [fixture.transfer, provider.transfer], plan,
        historicalDocuments: [historicalDocument(bytes)],
      });
      const body = testTextBody;
      const result = await verify(historical);
      expect(result.materials).toHaveLength(2);
      expect([...result.historicalEntries!.values()]).toMatchObject([[{ entryId: dymodTestEntryId, kind: 'worldbook' }]]);
      const forged = originalBody(body.replace('three', 'seven'));
      await expect(verify(forged)).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    });

    it('reuses every release of a repeated installation and still checks the Index bytes it reuses', async () => {
      const { provider, registrySnapshot, historical, plan, historicalDocument } = await ownerAndProvider();
      const verifier = transportVerifier();
      const install = (indexBytes = registrySnapshot.indexBytes) => runPromise(verifier.verifyDecoded({
        plan,
        registrySnapshot: { ...registrySnapshot, indexBytes: Uint8Array.from(indexBytes) },
        artifacts: [structuredClone(fixture.transfer), structuredClone(provider.transfer)],
        historicalDocuments: [historicalDocument(Uint8Array.from(historical))],
      }, 'transfer'));

      const first = await install();
      const repeated = await install();
      expect(repeated.materials).toEqual(first.materials);
      // A smaller release verified later no longer evicts the earlier one.
      repeated.materials.forEach((material, index) => {
        expect(material.entries).toBe(first.materials[index]!.entries);
        expect(material.replacements).toBe(first.materials[index]!.replacements);
      });
      expect(repeated.historicalCard?.('5.7.0')).toBe(first.historicalCard?.('5.7.0'));

      const tampered = Uint8Array.from(registrySnapshot.indexBytes);
      tampered[tampered.length - 2]! ^= 1;
      await expect(install(tampered)).rejects.toMatchObject({ stage: 'registry-snapshot' });
      await expect(install()).resolves.toMatchObject({ materials: first.materials });
    });

    it('verifies a patch-only release and returns its replacements apart from additions', async () => {
      const { materials } = await verifyFixture(patchOnly);
      expect(materials).toEqual([{
        release: patchOnly.transfer.release,
        package: patchOnly.releaseDocument.package,
        entries: [],
        replacements: expectedReplacements(),
      }]);
      await expect(verifyWorkshopDymodRelease(registry(), patchOnly.transfer)).resolves.toMatchObject({
        entries: [],
        replacements: expectedReplacements(),
      });
    });

    it('returns the physical additions as installation inventory and the replacements separately', async () => {
      const { materials } = await verifyFixture(mixed);
      expect(materials[0]?.entries.map(({ entryId, kind }) => ({ entryId, kind })))
        .toEqual([{ entryId: dymodTestEntryId, kind: 'worldbook' }]);
      expect(materials[0]?.replacements).toEqual(expectedReplacements(true));
    });

    it.each([
      ['a different text hunk', (entry: Record<string, unknown>) => ({
        ...entry, textPatch: { ...signedTextPatch, diff: '@@ -1 +1 @@\n-Ascension\n+Other\n' },
      })],
      ['a different patch', (entry: Record<string, unknown>) => ({
        ...entry,
        patch: [{ op: 'replace', path: '/worldbook/content', value: 'Other snow.' }],
      })],
      ['a different target', (entry: Record<string, unknown>) => ({
        ...entry,
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.rain' },
      })],
    ])('rejects a ReleaseDocument whose replacement states %s than its signed document', async (_case, change) => {
      const document = structuredClone(mixed.releaseDocument) as unknown as { entries: Record<string, Record<string, unknown>> };
      document.entries[replacementEntryIds[0]] = change(document.entries[replacementEntryIds[0]]!);
      const forged = await withReleaseDocument(mixed, document);
      await expect(verifyFixture(forged)).rejects.toMatchObject({
        code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
        stage: 'artifacts',
      });
    });

    it('rejects a ReleaseDocument that states a signed replacement as an addition', async () => {
      const document = structuredClone(mixed.releaseDocument) as unknown as {
        entries: Record<string, Record<string, unknown>>;
        ordering: Record<string, string[]>;
      };
      document.entries[replacementEntryIds[0]] = {
        type: 'worldbook',
        operation: 'add',
        defaultEnabled: true,
        content: addedContent(mixed.releaseDocument),
      };
      document.ordering.worldbookOrder = [dymodTestEntryId, replacementEntryIds[0]];
      const forged = await withReleaseDocument(mixed, document);
      await expect(verifyFixture(forged)).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED' });
    });

    it('rejects plan patches that drift from the signed replacements', async () => {
      const reordered = structuredClone(mixed.plan);
      reordered.target.replacements.reverse();
      await expect(verifyFixture({ ...mixed, plan: reordered })).resolves.toMatchObject({ materials: [{}] });
      const missing = structuredClone(mixed.plan);
      missing.target.replacements[1] = { ...missing.target.replacements[1]!, declarations: [], write: 'restore' };
      const retargeted = structuredClone(mixed.plan);
      const otherTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.other' };
      retargeted.target.replacements[1] = { ...retargeted.target.replacements[1]!, target: otherTarget };
      const additionAsPatch = structuredClone(mixed.plan);
      additionAsPatch.target.packages[0]!.entries = [];

      for (const [label, plan] of [
        ['missing', missing],
        ['retargeted', retargeted],
        ['missing addition', additionAsPatch],
      ] as const) {
        expect(workshopTavernApplyPlanSchemaV3.safeParse(plan).success, label).toBe(true);
        await expect(verifyFixture({ ...mixed, plan }), label).rejects.toMatchObject({
          code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
          stage: 'artifacts',
        });
      }
    });

    it('checks signed replacement targets even after the host has decoded the plan', async () => {
      const plan = workshopTavernApplyPlanSchemaV3.parse(mixed.plan);
      plan.target.replacements[1]!.target.entryId = 'daoyuan.regex.other';
      const verifier = transportVerifier();
      const verify = (candidate: typeof plan) => runPromise(verifier.verifyDecoded({
        plan: candidate,
        registrySnapshot: mixed.registrySnapshot,
        artifacts: [structuredClone(mixed.transfer)],
      }, 'transfer'));
      await verify(mixed.plan);
      await expect(verify(plan)).rejects.toMatchObject({ code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED', stage: 'artifacts' });
    });

    it('verifies a partial source inventory of patches in signed order', async () => {
      const selected = mixed.plan.target.packages[0]!;
      const plan = workshopTavernApplyPlanSchemaV3.parse({
        ...mixed.plan,
        source: {
          ...mixed.plan.source,
          packages: [{
            release: selected.release,
            contentVersion: selected.contentVersion,
            entries: [],
          }],
          replacements: [{
            target: replacementTargets[1],
            kind: replacementKinds[1],
            ownerVersion: '5.6.0',
            declarations: [mixed.plan.target.replacements[1]!.declarations[0]!],
          }],
        },
      });
      await expect(verifyFixture({ ...mixed, plan })).resolves.toMatchObject({ materials: [{}] });
    });
  });

  it('rejects patches for a release signed below entry-content 4', async () => {
    // The plan schema admits no patch at an entry-content version without
    // operations, and a shipped release declares no replacement.
    const plan = structuredClone(fixture.plan);
    const { packageId, version } = plan.target.packages[0]!.release;
    plan.target.coreVersion = '5.6.0';
    plan.target.replacements = [{
      target: replacementTargets[0], kind: 'worldbook', contentSha256: 'a'.repeat(64), write: 'reconcile',
      declarations: [{ packageId, version, entryId: replacementEntryIds[0] }],
    }];
    expect(workshopTavernApplyPlanSchemaV3.safeParse(plan).success).toBe(false);
  });

  it('verifies one release against its recorded identity without an apply plan', async () => {
    const material = await verifyWorkshopDymodRelease(registry(), regexFixture.transfer);
    expect(material).toEqual({
      release: regexFixture.transfer.release,
      package: regexFixture.releaseDocument.package,
      entries: [{
        entryId: dymodTestEntryId,
        kind: 'regex',
        defaultEnabled: true,
        content: addedContent(regexFixture.releaseDocument),
      }],
      replacements: [],
    });
  });

  it('rejects a release whose recorded identity, signature or bytes do not match', async () => {
    const otherDocument = sha256(canonicalBytes({ other: true }));
    const forgedBytes = Uint8Array.from(regexFixture.transfer.artifactBytes);
    forgedBytes[Math.floor(forgedBytes.byteLength / 2)]! ^= 0x01;
    const rejected = { code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED', stage: 'artifacts' };

    await expect(verifyWorkshopDymodRelease(registry(), {
      ...regexFixture.transfer,
      release: { ...regexFixture.transfer.release, releaseDocumentSha256: otherDocument },
    })).rejects.toMatchObject({ ...rejected, reason: 'digest-mismatch', ruleId: 'installation.transport.release-document-bytes' });
    await expect(verifyWorkshopDymodRelease(registry(), {
      ...regexFixture.transfer,
      release: {
        ...regexFixture.transfer.release,
        artifact: { ...regexFixture.transfer.release.artifact, sha256: sha256(forgedBytes) },
      },
      artifactBytes: forgedBytes,
    })).rejects.toMatchObject({ ...rejected, reason: 'release-identity-mismatch', ruleId: 'installation.transport.release-identity' });
    const untrusted = registry();
    await expect(verifyWorkshopDymodRelease({
      ...untrusted,
      data: {
        ...untrusted.data,
        keys: { [registrySnapshotSigningKeyId]: untrusted.data.keys[registrySnapshotSigningKeyId]! },
      },
    }, regexFixture.transfer)).rejects.toMatchObject({ ...rejected, reason: 'signing-key-unknown', ruleId: 'installation.archive.manifest-signature' });
  });

  it('raises a bug as itself instead of refusing the bytes for it', async () => {
    const bug = new TypeError('clock bug');
    const verifier = createWorkshopDymodTransportVerifier(registry(), { now: () => { throw bug; } });
    const raised: unknown = await verifier.verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    }).catch((error: unknown) => error);
    expect(raised).toBe(bug);
    expect(readFailureKind(raised)).toBe('defect');
  });

  it('consumes a transferred archive without detaching a borrowed release document view', async () => {
    const artifactBytes = Uint8Array.from(fixture.transfer.artifactBytes);
    const shared = new Uint8Array(fixture.transfer.releaseDocumentBytes.length + 1);
    shared.set(fixture.transfer.releaseDocumentBytes, 1);
    const result = await runPromise(transportVerifier().verifyDecoded({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [{ ...fixture.transfer, artifactBytes, releaseDocumentBytes: shared.subarray(1) }],
    }, 'transfer'));
    expect(result.materials[0]?.entries[0]?.entryId).toBe(dymodTestEntryId);
    expect(artifactBytes.byteLength).toBe(0);
    expect(shared.subarray(1)).toEqual(fixture.transfer.releaseDocumentBytes);
  });

  it('rechecks transferred bytes and the current signing key after a successful installation', async () => {
    const keys = registry();
    const verifier = transportVerifier(keys);
    const verify = (artifact = structuredClone(fixture.transfer)) => runPromise(verifier.verifyDecoded({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [artifact],
    }, 'transfer'));

    const first = await verify();
    const repeated = await verify();
    expect(repeated.materials).toEqual(first.materials);
    for (const field of ['artifactBytes', 'releaseDocumentBytes'] as const) {
      const corrupted = structuredClone(fixture.transfer);
      corrupted[field][0]! ^= 1;
      await expect(verify(corrupted)).rejects.toMatchObject({ stage: 'artifacts' });
    }
    delete keys.data.keys[dymodTestSigningKeyId];
    await expect(verify()).rejects.toMatchObject({ stage: 'artifacts' });
  });

  it('frees its private byte snapshots at their last read and never a caller\'s bytes', async () => {
    const verifier = transportVerifier();
    const documentBytes = fixture.transfer.releaseDocumentBytes.byteLength;
    const artifactBytes = fixture.transfer.artifactBytes.byteLength;
    const freed = async (verify: () => Promise<unknown>) => {
      released.length = 0;
      await verify();
      expect(released.every(({ bytes }) => bytes.byteLength === 0)).toBe(true);
      return released.map(({ byteLength }) => byteLength);
    };
    const install = () => runPromise(verifier.verifyDecoded({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [structuredClone(fixture.transfer)],
    }, 'transfer'));

    // A first install frees the document before decoding the archive; a reuse frees both after hashing.
    await expect(freed(install)).resolves.toEqual([documentBytes, artifactBytes]);
    await expect(freed(install)).resolves.toEqual([documentBytes, artifactBytes]);
    // Without a transfer only the private archive copy is freed.
    await expect(freed(() => verifier.verify({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    }))).resolves.toEqual([artifactBytes]);
    expect(fixture.transfer.releaseDocumentBytes.byteLength).toBe(documentBytes);
    expect(fixture.transfer.artifactBytes.byteLength).toBe(artifactBytes);
  });

  it('checks the artifact digest after the host has decoded the frame', async () => {
    const artifactBytes = Uint8Array.from(fixture.transfer.artifactBytes);
    artifactBytes[0]! ^= 1;
    await expect(runPromise(transportVerifier().verifyDecoded({
      plan: fixture.plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [{ ...fixture.transfer, artifactBytes }],
    }))).rejects.toMatchObject({ stage: 'artifacts' });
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
    const updated = await withReleaseDocument(fixture, releaseDocument);
    const plan = structuredClone(updated.plan);
    plan.evidence[0]!.artifact.sha256 = artifactSha256;
    plan.target.packages[0]!.release.artifactSha256 = artifactSha256;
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

    await expect(transportVerifier().verify({
      plan,
      registrySnapshot: updated.registrySnapshot,
      artifacts: [transfer],
    })).rejects.toMatchObject({
      code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
      stage: 'artifacts',
      reason: 'archive-invalid',
      cause: { name: 'DymodArchiveError' },
    });
  });
});

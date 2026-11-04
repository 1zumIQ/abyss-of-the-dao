import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { createHash } from 'node:crypto';

import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  workshopTavernApplyPlanSchemaV2,
  type WorkshopTavernApplyPlanV2,
  type WorkshopTavernArtifactTransferV1,
} from '@daoyuan/domain/tavern';
import {
  upgradeWorkshopCharacterPoolSupersededRegex,
  workshopCharacterPoolSupersededReplaceStrings,
} from '@daoyuan/domain/tavern/character-regex-contract';
import {
  createWorkshopDymodTransportVerifier,
  verifyWorkshopDymodRelease,
} from '@daoyuan/rules/transport/verifier';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import {
  workshopReleaseDocumentPersistedSchema,
  normalizeWorkshopReleaseDocument,
  type WorkshopDymodPublicKeyRegistryEnvelopeV1,
  type WorkshopReleaseDocument,
} from '@daoyuan/domain/dymod/contracts';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { buildDymodArchive } from './builder';
import {
  createDymodTestBuild,
  dymodTestEntryId,
  dymodTestPackageRecordId,
  dymodTestSigningKeyId,
} from '@daoyuan/rules/testing/dymod-archive-fixtures';
import {
  createDymodTestWorldbook,
} from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  registrySnapshotDescriptorWireSchemaV1,
  encodeRegistryCanonicalJson,
  encodeRegistryIndexWire,
  decodeRegistryIndexWire,
  registryIndexWireSchemaV2,
} from '@daoyuan/domain/registry/snapshot';

import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { identifyOpeningDirectory, openingDirectoryLocator } from '@daoyuan/domain/registry/opening-directory';

const rawPublicKey =
  '11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo';
const secondEntryId = 'entry_018f0f24-7b6c-7a11-8bc4-121212121213';
const encoder = new TextEncoder();
const registrySnapshotSigningKeyId = 'registry-snapshot-test-v1';
const registryObservedAt = Date.parse('2026-08-24T12:00:00.000Z');
let registrySnapshotPrivateKey: CryptoKey;
let registrySnapshotPublicKeyValue = '';

function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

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
  plan: WorkshopTavernApplyPlanV2;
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
): Promise<VerifierFixture> {
  const script = scriptPaddingBytes === 0
    ? scriptContent
    : { ...scriptContent, content: `${scriptContent.content}\n// ${'x'.repeat(scriptPaddingBytes)}` };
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
    schemaVersion: 3,
    contentVersion: buildInput.manifestPayloadSource.contentVersion,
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
          defaultEnabled: true,
          content: secondEntityContent,
        },
      } : {}),
      ...(includeScriptEntry ? {
        [scriptEntryId]: {
          type: 'script' as const,
          defaultEnabled: script.enabled,
          content: script,
        },
      } : {}),
    },
    ordering: buildInput.manifestPayloadSource.ordering,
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
  const registryAuthority = await createRegistrySnapshot(
    releaseDocument,
    releaseDocumentBytes,
  );
  const plan = workshopTavernApplyPlanSchemaV2.parse({
    kind: 'source-target',
    snapshotId: 'snapshot_fixture_0001',
    registry: registryAuthority.identity,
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

async function withReleaseDocument(
  fixture: VerifierFixture,
  value: unknown,
): Promise<VerifierFixture> {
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

describe('Scripts DYM transport verifier against Workshop artifacts', () => {
  let fixture: VerifierFixture;
  let assetFixture: VerifierFixture;
  let characterFixture: VerifierFixture;
  let coverFixture: VerifierFixture;
  let entryMarkdownFixture: VerifierFixture;
  let regexFixture: VerifierFixture;
  let orderedFixture: VerifierFixture;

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
    ] = await Promise.all([
      createVerifierFixture(),
      createVerifierFixture(1),
      createVerifierFixture(2, 'character'),
      createVerifierFixture(1, 'worldbook', 'package-cover'),
      createVerifierFixture(1, 'worldbook', 'entry-markdown'),
      createVerifierFixture(0, 'regex'),
      createVerifierFixture(0, 'worldbook', 'content', true),
    ]);
  });

  it.each(['registry-snapshot', 'artifacts'] as const)(
    'verifies through the Ed25519 fallback when the browser rejects the algorithm at %s',
    async (stage) => {
      const original = nativeSubtleForTest().importKey.bind(nativeSubtleForTest());
      const unsupportedKey = stage === 'registry-snapshot'
        ? registrySnapshotPublicKeyValue
        : rawPublicKey;
      const spy = vi.spyOn(nativeSubtleForTest(), 'importKey').mockImplementation((...args) => {
        if (
          args[1] instanceof ArrayBuffer
          && base64url(new Uint8Array(args[1])) === unsupportedKey
        ) {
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
        if (
          args[1] instanceof ArrayBuffer
          && base64url(new Uint8Array(args[1])) === unavailableKey
        ) {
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
        content: fixture.releaseDocument.entries[dymodTestEntryId]!.content,
      }],
    }]);

    const { materials: regexMaterials } = await verifier.verify({
      plan: regexFixture.plan,
      registrySnapshot: regexFixture.registrySnapshot,
      artifacts: [regexFixture.transfer],
    });
    expect(regexMaterials[0]?.entries[0]).toMatchObject({
      entryId: dymodTestEntryId,
      kind: 'regex',
      content: regexFixture.releaseDocument.entries[dymodTestEntryId]!.content,
    });
  });

  it('accepts the exact signed README and image resource closure', async () => {
    await expect(transportVerifier().verify({
      plan: assetFixture.plan,
      registrySnapshot: assetFixture.registrySnapshot,
      artifacts: [assetFixture.transfer],
    })).resolves.toMatchObject({ materials: [{}] });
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
    const plan = workshopTavernApplyPlanSchemaV2.parse({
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
    const plan = workshopTavernApplyPlanSchemaV2.parse({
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

  it('requires Registry authority but no artifact for preserve-current', async () => {
    const plan = structuredClone(fixture.plan);
    plan.source.packages = plan.target.packages.map((pkg) => ({
      release: pkg.release,
      contentVersion: pkg.contentVersion,
      entries: pkg.entries.map(({ body: _body, ...entry }) => entry),
    }));
    plan.target.packages[0]!.entries[0]!.body.mode = 'preserve-current';
    plan.evidence = [];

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

  it('verifies a plan V2 that upgrades an outdated Workshop character-pool body in place', async () => {
    const content = {
      findRegex: '/\\[RANDOM_NPC\\]/',
      replaceString: workshopCharacterPoolSupersededReplaceStrings('5.2.0', 0)[0]!,
      trimStrings: [],
      source: {
        userInput: true,
        aiOutput: true,
        slashCommand: false,
        worldInfo: true,
        reasoning: false,
      },
      destination: { display: false, prompt: true },
      runOnEdit: false,
      minDepth: null,
      maxDepth: null,
    };
    const cardRegex = {
      sourceId: 'card_regex_000001',
      entryId: WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[0].generatedEntryId,
      componentId: WORKSHOP_TAVERN_CHARACTER_REGEX_COMPONENT_IDS.workshop,
      sourceIdentity: {
        id: '123e4567-e89b-42d3-a456-426614174000',
        scriptName: 'Random pool',
      },
      enabled: true,
      content,
    };
    const plan = workshopTavernApplyPlanSchemaV2.parse({
      ...fixture.plan,
      source: { ...fixture.plan.source, cardRegexes: [cardRegex] },
      target: {
        ...fixture.plan.target,
        cardRegexes: [{
          ...cardRegex,
          content: upgradeWorkshopCharacterPoolSupersededRegex(0, content),
        }],
      },
    });

    await expect(transportVerifier().verify({
      plan,
      registrySnapshot: fixture.registrySnapshot,
      artifacts: [fixture.transfer],
    })).resolves.toMatchObject({ materials: [{}] });
  });

  it('verifies source-only Registry authority while rejecting extra material', async () => {
    const selected = fixture.plan.target.packages[0]!;
    const removalPlan = workshopTavernApplyPlanSchemaV2.parse({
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
      const compactBytes = canonicalBytes(encodeRegistryIndexWire(decodeRegistryIndexWire(historicalWire)));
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

  it('rejects tampered Registry authority before zero-artifact preservation', async () => {
    const preservePlan = structuredClone(fixture.plan);
    preservePlan.source.packages = preservePlan.target.packages.map((pkg) => ({
      release: pkg.release,
      contentVersion: pkg.contentVersion,
      entries: pkg.entries.map(({ body: _body, ...entry }) => entry),
    }));
    preservePlan.target.packages[0]!.entries[0]!.body.mode = 'preserve-current';
    preservePlan.evidence = [];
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

    const cases = [
      ['descriptor signature', preservePlan, {
        ...fixture.registrySnapshot,
        descriptorBytes: canonicalBytes(badSignatureDescriptor),
      }],
      ['descriptor generation', generationPlan, fixture.registrySnapshot],
      ['declared Index SHA-256', indexHashPlan, fixture.registrySnapshot],
      ['Index hash', preservePlan, {
        ...fixture.registrySnapshot,
        indexBytes: changedIndexBytes,
      }],
      ['Index byte length', preservePlan, {
        ...fixture.registrySnapshot,
        descriptorBytes: wrongLengthDescriptorBytes,
      }],
      ['Index canonical bytes', preservePlan, await bindRegistryIndexBytes(
        fixture.registrySnapshot,
        paddedIndexBytes,
      )],
      ['expired descriptor', preservePlan, {
        ...fixture.registrySnapshot,
        descriptorBytes: expiredDescriptorBytes,
      }],
      ['not-yet-valid descriptor', preservePlan, {
        ...fixture.registrySnapshot,
        descriptorBytes: notYetValidDescriptorBytes,
      }],
    ] as const;

    for (const [label, plan, registrySnapshot] of cases) {
      await expect(transportVerifier().verify({
        plan,
        registrySnapshot,
        artifacts: [],
      }), label).rejects.toMatchObject({
        code: 'WORKSHOP_DYMOD_VERIFICATION_FAILED',
        stage: 'registry-snapshot',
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
      schemaVersion: 4,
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
      removedProfileDocument,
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
      const drifted = await withReleaseDocument(assetFixture, {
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
      content: characterFixture.releaseDocument.entries[dymodTestEntryId]!.content,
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
      if (entry?.type === 'regex' || entry?.type === 'script' || entry?.content.images[0] === undefined) {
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

  it('verifies one release against its recorded identity without an apply plan', async () => {
    const material = await verifyWorkshopDymodRelease(registry(), regexFixture.transfer);
    expect(material).toEqual({
      release: regexFixture.transfer.release,
      package: regexFixture.releaseDocument.package,
      entries: [{
        entryId: dymodTestEntryId,
        kind: 'regex',
        defaultEnabled: true,
        content: regexFixture.releaseDocument.entries[dymodTestEntryId]!.content,
      }],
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
    })).rejects.toMatchObject(rejected);
    await expect(verifyWorkshopDymodRelease(registry(), {
      ...regexFixture.transfer,
      release: {
        ...regexFixture.transfer.release,
        artifact: { ...regexFixture.transfer.release.artifact, sha256: sha256(forgedBytes) },
      },
      artifactBytes: forgedBytes,
    })).rejects.toMatchObject(rejected);
    const untrusted = registry();
    await expect(verifyWorkshopDymodRelease({
      ...untrusted,
      data: {
        ...untrusted.data,
        keys: { [registrySnapshotSigningKeyId]: untrusted.data.keys[registrySnapshotSigningKeyId]! },
      },
    }, regexFixture.transfer)).rejects.toMatchObject(rejected);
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
    });
  });
});

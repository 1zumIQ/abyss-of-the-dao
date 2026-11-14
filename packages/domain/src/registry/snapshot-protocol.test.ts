import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import {
  registryIndexWireSchemaV2,
  registryIndexWireSchemaV3,
  registryArtifactPathnameSchemaV1,
  registryReleaseDocumentPathnameSchemaV1,
  RegistrySnapshotFreshnessError,
  RegistrySnapshotSignatureVerificationError,
  assertRegistrySnapshotDescriptorFreshAtV1,
  createRegistrySnapshotPayloadSignatureBytesV1,
  createRegistrySnapshotProtectedSignatureBytesV1,
  decodeRegistrySnapshotDescriptorWire,
  type RegistrySnapshotSignatureVerificationKey,
  migrateRegistrySnapshotDescriptorWireToCurrent,
  verifyRegistrySnapshotDescriptorSignaturePrimitiveV1,
  RegistrySnapshotLinkageVerificationError,
  assertReleaseDocumentMatchesIndexReleaseV1,
  decodeRegistrySnapshotDescriptorCanonicalBytesV1,
  verifyRegistryIndexCanonicalBytes,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  verifyReleaseDocumentBytesAgainstIndexReleaseV1,
  UnsupportedRegistryWireSchemaVersionError,
  encodeRegistryCanonicalJson,
  decodeRegistryIndexWire,
  identifyRegistryIndex,
  registryIndexWireSchemaV1,
  RegistryIndexSchemaVersion,
} from '@daoyuan/domain/registry/snapshot';
import {
  workshopDymodReleaseAssetPathnameSchemaV1,
} from '@daoyuan/content/workshop-identity/release-object-pathname';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT,
  registryIndexPathnameSchemaV1,
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/authority';
import {
  REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@daoyuan/domain/registry/snapshot-limits';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { assert, describe, expect, it } from 'vitest';

import {
  decodeReleaseDocumentWire,
  encodeReleaseDocumentWireAt,
  identifyReleaseDocument,
  releaseDocumentWireSchemaV1,
  type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';

const sha = (character: string) => character.repeat(64);
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.protocol_fixture`;
const packageRecordId = '018f0000-0000-7000-8000-000000000002';
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const assetId = 'asset_018f0000-0000-7000-8000-000000000003';
const secondAssetId = 'asset_018f0000-0000-7000-8000-000000000004';

const descriptor = {
  schemaVersion: 1,
  trustDomain: 'preview',
  generation: '9007199254740992',
  createdAt: '2026-07-20T00:00:00.000Z',
  expiresAt: '2026-07-27T00:00:00.000Z',
  contentBaseUrl: 'https://workshop-content.example/',
  indexPath: `workshop-static/registry/v1/indexes/${sha('a')}.json`,
  indexSha256: sha('a'),
  indexByteLength: 42,
  signature: {
    algorithm: 'Ed25519',
    keyId: 'workshop-preview-v1',
    value: 'A'.repeat(86),
  },
} as const;

const releaseDocument = {
  schemaVersion: 1,
  package: {
    type: 'mod',
    id: packageId,
    name: `${publisherId}.protocol_fixture`,
    version: '2.0.0',
    displayName: 'Protocol fixture',
    publisherId,
  },
  summary: 'A strict Registry protocol fixture',
  tags: ['story'],
  artifact: {
    sha256: sha('b'),
    byteLength: 1_024,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
  dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
  conflicts: {},
  entries: {
    [entryId]: {
      type: 'regex',
      defaultEnabled: true,
      content: {
        id: '00000000-0000-4000-8000-000000000001',
        scriptName: 'Protocol fixture',
        disabled: false,
        runOnEdit: false,
        findRegex: 'fixture',
        trimStrings: [],
        replaceString: 'verified',
        placement: [1],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: false,
        promptOnly: false,
      },
    },
  },
  ordering: {
    worldbookOrder: [],
    regexOrder: [entryId],
    styleOrder: [],
  },
  readme: '# Protocol fixture',
  styles: {},
  assets: {},
} as const;

const releaseDocumentLocator = {
  pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/2.0.0/release-document.json',
  sha256: sha('c'),
  byteLength: 2_048,
  mediaType: 'application/json',
} as const;

const index = {
  schemaVersion: 1,
  cardManifests: [],
  packages: [{
    packageId,
    type: 'mod',
    availability: 'available',
    publisher: {
      publisherId,
      currentDisplayName: 'Protocol publisher',
      currentAvatarUrl: null,
    },
    releases: [{
      version: '2.0.0',
      availability: 'available',
      displayName: 'Protocol fixture',
      summary: 'A strict Registry protocol fixture',
      tags: ['story'],
      publishedAt: '2026-07-20T00:00:00.000Z',
      counts: {
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: 0,
        characterEntries: 0,
        regexEntries: 1,
        styles: 0,
        assets: 0,
      },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      thumbnail: null,
      artifact: {
        ...releaseDocument.artifact,
      },
      releaseDocument: releaseDocumentLocator,
    }, {
      version: '1.0.0',
      availability: 'yanked',
      displayName: 'Protocol fixture archived',
      summary: 'A yanked historical release',
      tags: ['visual'],
      publishedAt: '2026-07-19T00:00:00.000Z',
      counts: {
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: 0,
        characterEntries: 0,
        regexEntries: 1,
        styles: 0,
        assets: 0,
      },
      dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
      conflicts: {},
      thumbnail: null,
      artifact: {
        sha256: sha('d'),
        byteLength: 900,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      releaseDocument: {
        ...releaseDocumentLocator,
        pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/release-document.json',
        sha256: sha('e'),
      },
    }],
  }],
} as const;

const utf8Encoder = new TextEncoder();

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await nativeSubtleForTest().digest(
    'SHA-256',
    Uint8Array.from(bytes).buffer,
  );
  return Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
}

async function createSignedDescriptor(descriptorInput: unknown = descriptor) {
  const descriptorWire = decodeRegistrySnapshotDescriptorWire(descriptorInput);
  const keyPair = await nativeSubtleForTest().generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) throw new TypeError('Expected an Ed25519 key pair');
  const protectedBytes = createRegistrySnapshotProtectedSignatureBytesV1(
    descriptorWire,
  ).bytes;
  const signature = new Uint8Array(await nativeSubtleForTest().sign(
    { name: 'Ed25519' },
    keyPair.privateKey,
    Uint8Array.from(protectedBytes).buffer,
  ));
  const rawPublicKey = new Uint8Array(await nativeSubtleForTest().exportKey(
    'raw',
    keyPair.publicKey,
  ));
  return {
    descriptor: {
      ...descriptorWire,
      signature: {
        ...descriptorWire.signature,
        value: encodeBase64Url(signature),
      },
    },
    rawPublicKey,
  } as const;
}

async function createCanonicalHashChain() {
  const documentIdentity = await identifyReleaseDocument(releaseDocument);
  const availableRelease = {
    ...index.packages[0].releases[0],
    releaseDocument: {
      ...index.packages[0].releases[0].releaseDocument,
      sha256: documentIdentity.sha256,
      byteLength: documentIdentity.byteLength,
    },
  };
  const linkedIndex = {
    ...index,
    packages: [{
      ...index.packages[0],
      releases: [availableRelease, index.packages[0].releases[1]],
    }],
  };
  const currentLinkedIndex = decodeRegistryIndexWire(linkedIndex);
  const currentPackage = currentLinkedIndex.packages[0];
  if (currentPackage.availability !== 'available') {
    throw new TypeError('Expected an available Registry fixture');
  }
  const indexIdentity = await identifyRegistryIndex(linkedIndex);
  const linkedDescriptor = {
    ...descriptor,
    indexPath: `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
  };
  return {
    descriptor: linkedDescriptor,
    index: currentLinkedIndex,
    indexPackage: currentPackage,
    indexBytes: indexIdentity.bytes,
    releaseDocumentBytes: documentIdentity.bytes,
  } as const;
}

describe('Workshop RegistrySnapshot protocol v1', () => {
  it('keeps V2 bytes intact while V3 carries a Discord avatar', async () => {
    const normalized = decodeRegistryIndexWire(index);
    const openingDirectory = { pathname: `workshop-static/registry/v1/opening-directories/${sha('a')}.json`, sha256: sha('a'), byteLength: 128 };
    const historical = registryIndexWireSchemaV2.parse({ ...normalized, schemaVersion: 2, openingDirectory, packages: normalized.packages.map(pkg => pkg.availability === 'withdrawn' ? pkg : {
      ...pkg, releases: pkg.releases.map(({ contentVersion: _contentVersion, counts: { scriptEntries: _scriptEntries, ...counts }, ...release }) => ({ ...release, counts })),
    }) });
    const identity = await identifyRegistryIndex(historical);
    const verified = await verifyRegistryIndexCanonicalBytes(identity.bytes);
    expect(verified.sourceSchemaVersion).toBe(2);
    expect(verified.current.schemaVersion).toBe(RegistryIndexSchemaVersion);
    expect(verified.identity.bytes).toEqual(identity.bytes);
    const current = { ...historical, schemaVersion: 3, packages: historical.packages.map(pkg => pkg.availability === 'available' && pkg.type === 'mod' ? {
      ...pkg, publisher: { ...pkg.publisher, currentAvatarUrl: 'https://cdn.discordapp.com/avatars/123/abcdef.webp?size=128' },
    } : pkg) };
    expect(registryIndexWireSchemaV3.parse(current).packages).toEqual(current.packages);
    const currentIdentity = await identifyRegistryIndex(current);
    const verifiedCurrent = await verifyRegistryIndexCanonicalBytes(currentIdentity.bytes);
    expect(verifiedCurrent.sourceSchemaVersion).toBe(3);
    expect(verifiedCurrent.current).toEqual({ ...current, schemaVersion: RegistryIndexSchemaVersion, packages: current.packages.map(pkg => pkg.availability === 'withdrawn' ? pkg : {
      ...pkg, releases: pkg.releases.map(release => ({ ...release, contentVersion: 1, counts: { ...release.counts, scriptEntries: 0 } })),
    }) });
    expect(verifiedCurrent.identity.bytes).toEqual(currentIdentity.bytes);
    expect(() => registryIndexWireSchemaV2.parse({ ...current, schemaVersion: 2 })).toThrow();
    const bad = structuredClone(current);
    const pkg = bad.packages[0];
    if (pkg.availability === 'available' && pkg.type === 'mod') pkg.publisher.currentAvatarUrl = 'https://example.com/avatar.webp';
    expect(() => registryIndexWireSchemaV3.parse(bad)).toThrow();
  });

  it('normalizes historical V1 wires after their original schema accepts them', () => {
    const descriptorWire = decodeRegistrySnapshotDescriptorWire(descriptor);
    const indexWire = decodeRegistryIndexWire(index);
    const releaseDocumentWire = decodeReleaseDocumentWire(releaseDocument);

    expect(migrateRegistrySnapshotDescriptorWireToCurrent(descriptorWire)).toEqual(descriptor);
    expect(indexWire).toMatchObject({ schemaVersion: RegistryIndexSchemaVersion, openingDirectory: null });
    expect(indexWire.packages[0].releases[0]).toMatchObject({contentVersion: 1, counts: {openingPresets: 0, scriptEntries: 0}});
    expect(indexWire.schemaVersion).toBe(RegistryIndexSchemaVersion);
    expect(indexWire.packages[0].releases[0].artifact).not.toHaveProperty('pathname');
    expect(releaseDocumentWire).toEqual({...releaseDocument, schemaVersion: 3, contentVersion: 1, openingPresets: {}, ordering: {...releaseDocument.ordering, openingPresetOrder: [], scriptOrder: []}});
    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      schemaVersion: 5,
    })).toThrow(UnsupportedRegistryWireSchemaVersionError);
  });

  it('reads ReleaseDocument v3 by its entry-content tag and down-levels entry-content 1 to v2', () => {
    const current = decodeReleaseDocumentWire(releaseDocument);
    expect(current.contentVersion).toBe(1);
    const v2 = encodeReleaseDocumentWireAt(2, current);
    expect(v2).toMatchObject({ schemaVersion: 2 });
    expect(v2.ordering).not.toHaveProperty('scriptOrder');
    expect(decodeReleaseDocumentWire(v2)).toEqual(current);
    const v3 = encodeReleaseDocumentWireAt(3, current);
    expect(v3).toMatchObject({ schemaVersion: 3, contentVersion: 1 });
    expect(decodeReleaseDocumentWire(v3)).toEqual(current);

    const script: ReleaseDocument['entries'][string] = {
      type: 'script', defaultEnabled: true,
      content: {
        name: 'Counter', enabled: true, content: 'export {}', info: '',
        button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
      },
    };
    const scriptId = assetId.replace('asset_', 'entry_');
    const scripted: ReleaseDocument = {
      ...current,
      contentVersion: 2,
      entries: { ...current.entries, [scriptId]: script },
      ordering: { ...current.ordering, scriptOrder: [scriptId] },
    };
    expect(() => encodeReleaseDocumentWireAt(2, scripted)).toThrow(TypeError);
    expect(decodeReleaseDocumentWire(encodeReleaseDocumentWireAt(3, scripted))).toEqual(scripted);
    expect(() => decodeReleaseDocumentWire({ ...encodeReleaseDocumentWireAt(3, scripted), contentVersion: 1 })).toThrow();
    expect(() => decodeReleaseDocumentWire({ ...encodeReleaseDocumentWireAt(3, scripted), contentVersion: 3 })).toThrow();
  });

  it('admits only package-shared image pathnames in ReleaseDocument v4 and only release-keyed ones before it', () => {
    const current = decodeReleaseDocumentWire(releaseDocument);
    const assetSha256 = sha('f');
    const imageAsset = {
      label: 'Cover',
      path: 'assets/cover.webp',
      normalizerVersion: 'static-lossless-webp-v3',
      blobId: `sha256:${assetSha256}`,
      sha256: assetSha256,
      byteLength: 128,
      mediaType: 'image/webp',
      width: 64,
      height: 96,
      blurDataURL: 'data:image/webp;base64,AAAA',
    } as const;
    const sharedPathname = `packages/${packageRecordId}/assets/${assetSha256}.webp`;
    const releaseKeyedPathname = `packages/${packageRecordId}/releases/2.0.0/assets/${assetSha256}.webp`;
    const shared: ReleaseDocument = {
      ...current,
      schemaVersion: 4,
      assets: { [assetId]: { ...imageAsset, pathname: sharedPathname } },
    };
    const releaseKeyed: ReleaseDocument = {
      ...current,
      assets: { [assetId]: { ...imageAsset, pathname: releaseKeyedPathname } },
    };

    const v4 = encodeReleaseDocumentWireAt(4, shared);
    expect(v4).toMatchObject({ schemaVersion: 4, contentVersion: 1 });
    expect(decodeReleaseDocumentWire(v4)).toEqual(shared);
    const v3 = encodeReleaseDocumentWireAt(3, releaseKeyed);
    expect(decodeReleaseDocumentWire(v3)).toEqual(releaseKeyed);

    expect(() => decodeReleaseDocumentWire({
      ...v4, assets: { [assetId]: { ...imageAsset, pathname: releaseKeyedPathname } },
    })).toThrow();
    expect(() => decodeReleaseDocumentWire({
      ...v3, assets: { [assetId]: { ...imageAsset, pathname: sharedPathname } },
    })).toThrow();
    expect(() => decodeReleaseDocumentWire({
      ...encodeReleaseDocumentWireAt(2, releaseKeyed),
      assets: { [assetId]: { ...imageAsset, pathname: sharedPathname } },
    })).toThrow();
    // The requested version must be the document's own: it never re-chooses.
    expect(() => encodeReleaseDocumentWireAt(3, shared)).toThrow(TypeError);
    expect(() => encodeReleaseDocumentWireAt(4, releaseKeyed)).toThrow(TypeError);
    expect(() => encodeReleaseDocumentWireAt(2, shared)).toThrow(TypeError);
    expect(() => encodeReleaseDocumentWireAt(4, {
      ...shared, assets: { [assetId]: { ...imageAsset, pathname: releaseKeyedPathname } },
    })).toThrow();
  });

  it('rejects an invalid SemVer asset pathname without escaping safe decoding', () => {
    const assetSha256 = sha('d');
    const malformed = {
      ...releaseDocument,
      assets: {
        [assetId]: {
          label: 'Protocol asset',
          path: 'assets/protocol.webp',
          pathname: `packages/${packageRecordId}/releases/999999999999999999999.0.0/assets/${assetSha256}.webp`,
          normalizerVersion: 'static-lossless-webp-v3',
          blurDataURL: 'data:image/webp;base64,AAAA',
          blobId: `sha256:${assetSha256}`,
          sha256: assetSha256,
          byteLength: 128,
          mediaType: 'image/webp',
          width: 64,
          height: 64,
        },
      },
    };

    expect(releaseDocumentWireSchemaV1.safeParse(malformed).success).toBe(false);
  });

  it('keeps canonical identity bound to the current Index bytes', async () => {
    const encoded = encodeRegistryCanonicalJson(registryIndexWireSchemaV1, index);
    const verified = await verifyRegistryIndexCanonicalBytes(encoded.bytes);

    expect(verified).toMatchObject({
      sourceSchemaVersion: 1,
      current: { schemaVersion: RegistryIndexSchemaVersion, openingDirectory: null },
      identity: {
        canonicalJson: encoded.canonicalJson,
        byteLength: encoded.byteLength,
      },
    });
    expect(verified.identity.canonicalJson).toContain('"schemaVersion":1');
    expect(verified.current.packages[0].releases[0].artifact)
      .not.toHaveProperty('pathname');
    expect(Object.isFrozen(verified.current)).toBe(true);
  });

  it('verifies a real canonical descriptor to Index to ReleaseDocument hash chain', async () => {
    const chain = await createCanonicalHashChain();
    const signed = await createSignedDescriptor(chain.descriptor);
    const descriptorBytes = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      signed.descriptor,
    ).bytes;
    const decodedDescriptor = await decodeRegistrySnapshotDescriptorCanonicalBytesV1(
      descriptorBytes,
    );
    const authenticDescriptor = await verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
      decodedDescriptor.wire,
      {
        trustDomain: signed.descriptor.trustDomain,
        keyId: signed.descriptor.signature.keyId,
        rawPublicKey: signed.rawPublicKey,
      },
    );
    const freshDescriptor = assertRegistrySnapshotDescriptorFreshAtV1(
      authenticDescriptor,
      Date.parse(authenticDescriptor.createdAt),
    );
    const verifiedDescriptor = migrateRegistrySnapshotDescriptorWireToCurrent(
      freshDescriptor,
    );
    const verifiedIndex = await verifyRegistryIndexBytesAgainstDescriptorV1(
      verifiedDescriptor,
      chain.indexBytes,
    );
    const indexPackage = verifiedIndex.current.packages[0];
    assert(indexPackage?.availability === 'available');
    const verifiedDocument = await verifyReleaseDocumentBytesAgainstIndexReleaseV1(
      indexPackage,
      '2.0.0',
      chain.releaseDocumentBytes,
    );
    const [descriptorSha256, indexSha256, releaseDocumentSha256] = await Promise.all([
      sha256Hex(descriptorBytes),
      sha256Hex(chain.indexBytes),
      sha256Hex(chain.releaseDocumentBytes),
    ]);

    expect(decodedDescriptor.identity).toMatchObject({
      byteLength: descriptorBytes.byteLength,
      sha256: descriptorSha256,
    });
    expect(verifiedIndex.identity).toMatchObject({
      byteLength: chain.indexBytes.byteLength,
      sha256: indexSha256,
    });
    expect(chain.descriptor).toMatchObject({
      indexByteLength: chain.indexBytes.byteLength,
      indexSha256,
    });
    expect(verifiedDocument.identity).toMatchObject({
      byteLength: chain.releaseDocumentBytes.byteLength,
      sha256: releaseDocumentSha256,
    });
    expect(chain.indexPackage.releases[0].releaseDocument).toMatchObject({
      byteLength: chain.releaseDocumentBytes.byteLength,
      sha256: releaseDocumentSha256,
    });
    expect(verifiedDocument.wire.package.id).toBe(packageId);
    expect(Object.isFrozen(verifiedIndex.current)).toBe(true);
    expect(Object.isFrozen(verifiedIndex.current.packages[0].releases[0])).toBe(true);
    const mutableBytes = Uint8Array.from(chain.indexBytes);
    const pendingVerification = verifyRegistryIndexBytesAgainstDescriptorV1(
      chain.descriptor,
      mutableBytes,
    );
    mutableBytes.fill(0);
    const verifiedMutableInput = await pendingVerification;
    expect(verifiedMutableInput).toMatchObject({
      identity: { sha256: chain.descriptor.indexSha256 },
    });

    const expectedVerifiedBytes = Uint8Array.from(chain.indexBytes);
    const exposedVerifiedBytes = verifiedMutableInput.identity.bytes;
    expect(exposedVerifiedBytes).not.toBe(verifiedMutableInput.identity.bytes);
    exposedVerifiedBytes.fill(0);
    expect(verifiedMutableInput.identity.bytes).toEqual(expectedVerifiedBytes);
    expect(verifiedMutableInput.identity.byteLength).toBe(expectedVerifiedBytes.byteLength);
  });

  it('returns defensive canonical byte copies from the encoder', () => {
    const encoded = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    );
    const expectedBytes = encoded.bytes;
    const exposedBytes = encoded.bytes;

    expect(exposedBytes).not.toBe(expectedBytes);
    exposedBytes.fill(0);
    expect(encoded.bytes).toEqual(expectedBytes);
    expect(encoded.byteLength).toBe(expectedBytes.byteLength);
    expect(Object.isFrozen(encoded)).toBe(true);
  });

  it('rejects hostile raw wire bytes before schema decoding', async () => {
    const canonicalDescriptor = encodeRegistryCanonicalJson(
      registrySnapshotDescriptorWireSchemaV1,
      descriptor,
    ).canonicalJson;
    const hostileCases = [
      [
        'duplicate root key',
        utf8Encoder.encode('{"schemaVersion":1,"schemaVersion":1}'),
        'duplicate-object-key',
      ],
      [
        'duplicate nested key',
        utf8Encoder.encode('{"nested":{"key":1,"key":2},"schemaVersion":1}'),
        'duplicate-object-key',
      ],
      [
        'duplicate version discriminator',
        utf8Encoder.encode('{"schemaVersion":2,"schemaVersion":1}'),
        'duplicate-object-key',
      ],
      [
        'escaped duplicate key with an identical value',
        utf8Encoder.encode('{"schemaVersion":1,"\\u0073chemaVersion":1}'),
        'duplicate-object-key',
      ],
      ['leading whitespace', utf8Encoder.encode(` ${canonicalDescriptor}`), 'non-canonical-json'],
      ['member order', utf8Encoder.encode(JSON.stringify(descriptor)), 'non-canonical-json'],
      ['pretty JSON', utf8Encoder.encode(JSON.stringify(descriptor, null, 2)), 'non-canonical-json'],
      ['trailing whitespace', utf8Encoder.encode(`${canonicalDescriptor}\n`), 'non-canonical-json'],
      [
        'decimal suffix',
        utf8Encoder.encode(canonicalDescriptor.replace(
          '"schemaVersion":1',
          '"schemaVersion":1.0',
        )),
        'non-canonical-json',
      ],
      [
        'exponent notation',
        utf8Encoder.encode(canonicalDescriptor.replace(
          '"indexByteLength":42',
          '"indexByteLength":4.2e1',
        )),
        'non-canonical-json',
      ],
      [
        'escaped member name',
        utf8Encoder.encode(canonicalDescriptor.replace(
          '"schemaVersion"',
          '"\\u0073chemaVersion"',
        )),
        'non-canonical-json',
      ],
      [
        'UTF-8 BOM',
        Uint8Array.from([
          0xef,
          0xbb,
          0xbf,
          ...utf8Encoder.encode(canonicalDescriptor),
        ]),
        'non-canonical-json',
      ],
      ['truncated UTF-8', Uint8Array.from([0xc3, 0x28]), 'invalid-utf8'],
      ['overlong UTF-8', Uint8Array.from([0xc0, 0xaf]), 'invalid-utf8'],
      ['concatenated JSON', utf8Encoder.encode(`${canonicalDescriptor}{}`), 'invalid-json'],
      [
        'trailing NUL',
        Uint8Array.from([...utf8Encoder.encode(canonicalDescriptor), 0]),
        'invalid-json',
      ],
    ] as const;
    for (const [label, bytes, reason] of hostileCases) {
      await expect(
        decodeRegistrySnapshotDescriptorCanonicalBytesV1(bytes),
        label,
      ).rejects.toMatchObject({ reason });
    }

    await expect(decodeRegistrySnapshotDescriptorCanonicalBytesV1(
      utf8Encoder.encode(canonicalDescriptor.replace(
        '"schemaVersion":1',
        '"schemaVersion":2',
      )),
    )).rejects.toBeInstanceOf(UnsupportedRegistryWireSchemaVersionError);
    await expect(decodeRegistrySnapshotDescriptorCanonicalBytesV1(
      new Uint8Array(REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES + 1),
    )).rejects.toMatchObject({
      reason: 'byte-limit-exceeded',
    });

    const chain = await createCanonicalHashChain();
    await expect(verifyRegistryIndexBytesAgainstDescriptorV1(
      chain.descriptor,
      new Uint8Array(REGISTRY_INDEX_MAX_CANONICAL_BYTES + 1),
    )).rejects.toMatchObject({
      reason: 'byte-limit-exceeded',
    });
    await expect(verifyReleaseDocumentBytesAgainstIndexReleaseV1(
      chain.indexPackage,
      '2.0.0',
      new Uint8Array(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES + 1),
    )).rejects.toMatchObject({
      reason: 'byte-limit-exceeded',
    });
  });

  it('binds canonicality to received Index and ReleaseDocument bytes, not re-encoded objects', async () => {
    const chain = await createCanonicalHashChain();
    const nonCanonicalIndexBytes = utf8Encoder.encode(JSON.stringify(chain.index, null, 2));
    const nonCanonicalIndexSha256 = await sha256Hex(nonCanonicalIndexBytes);
    const descriptorForRawRepresentation = {
      ...chain.descriptor,
      indexPath:
        `workshop-static/registry/v1/indexes/${nonCanonicalIndexSha256}.json`,
      indexSha256: nonCanonicalIndexSha256,
      indexByteLength: nonCanonicalIndexBytes.byteLength,
    };
    await expect(verifyRegistryIndexBytesAgainstDescriptorV1(
      descriptorForRawRepresentation,
      nonCanonicalIndexBytes,
    )).rejects.toMatchObject({ reason: 'non-canonical-json' });

    const nonCanonicalDocumentBytes = utf8Encoder.encode(
      JSON.stringify(releaseDocument, null, 2),
    );
    const packageForRawRepresentation = {
      ...chain.indexPackage,
      releases: [{
        ...chain.indexPackage.releases[0],
        releaseDocument: {
          ...chain.indexPackage.releases[0].releaseDocument,
          sha256: await sha256Hex(nonCanonicalDocumentBytes),
          byteLength: nonCanonicalDocumentBytes.byteLength,
        },
      }, chain.indexPackage.releases[1]],
    };
    await expect(verifyReleaseDocumentBytesAgainstIndexReleaseV1(
      packageForRawRepresentation,
      '2.0.0',
      nonCanonicalDocumentBytes,
    )).rejects.toMatchObject({ reason: 'non-canonical-json' });
  });

  it('rejects an object discriminator accessor without invoking it', () => {
    let getterCalled = false;
    const accessorDescriptor = { ...descriptor } as Record<string, unknown>;
    Object.defineProperty(accessorDescriptor, 'schemaVersion', {
      enumerable: true,
      get() {
        getterCalled = true;
        return 1;
      },
    });

    expect(() => decodeRegistrySnapshotDescriptorWire(accessorDescriptor)).toThrow();
    expect(getterCalled).toBe(false);
  });

  it('fails closed when either side of the content hash chain is displaced', async () => {
    const chain = await createCanonicalHashChain();
    const wrongIndexHash = sha('f');
    await expect(verifyRegistryIndexBytesAgainstDescriptorV1({
      ...chain.descriptor,
      indexPath: `workshop-static/registry/v1/indexes/${wrongIndexHash}.json`,
      indexSha256: wrongIndexHash,
    }, chain.indexBytes)).rejects.toMatchObject({ reason: 'sha256-mismatch' });
    await expect(verifyRegistryIndexBytesAgainstDescriptorV1({
      ...chain.descriptor,
      indexByteLength: chain.descriptor.indexByteLength + 1,
    }, chain.indexBytes)).rejects.toMatchObject({ reason: 'byte-length-mismatch' });

    const packageWithWrongDocumentHash = {
      ...chain.indexPackage,
      releases: [{
        ...chain.indexPackage.releases[0],
        releaseDocument: {
          ...chain.indexPackage.releases[0].releaseDocument,
          sha256: sha('f'),
        },
      }, chain.indexPackage.releases[1]],
    };
    await expect(verifyReleaseDocumentBytesAgainstIndexReleaseV1(
      packageWithWrongDocumentHash,
      '2.0.0',
      chain.releaseDocumentBytes,
    )).rejects.toMatchObject({ reason: 'sha256-mismatch' });

    const packageWithWrongDocumentLength = {
      ...chain.indexPackage,
      releases: [{
        ...chain.indexPackage.releases[0],
        releaseDocument: {
          ...chain.indexPackage.releases[0].releaseDocument,
          byteLength:
            chain.indexPackage.releases[0].releaseDocument.byteLength + 1,
        },
      }, chain.indexPackage.releases[1]],
    };
    await expect(verifyReleaseDocumentBytesAgainstIndexReleaseV1(
      packageWithWrongDocumentLength,
      '2.0.0',
      chain.releaseDocumentBytes,
    )).rejects.toMatchObject({ reason: 'byte-length-mismatch' });
  });

  it('cross-checks all duplicated Index release facts against ReleaseDocument', () => {
    const availablePackage = index.packages[0];
    const mismatchedDocuments = [
      {
        ...releaseDocument,
        package: {
          ...releaseDocument.package,
          id: `mod:${publisherId}.other_fixture`,
          name: `${publisherId}.other_fixture`,
        },
      },
      {
        ...releaseDocument,
        package: { ...releaseDocument.package, version: '2.0.1' },
      },
      {
        ...releaseDocument,
        artifact: { ...releaseDocument.artifact, sha256: sha('f') },
      },
      {
        ...releaseDocument,
        dependencies: {
          ...releaseDocument.dependencies,
          'daoyuan.regex.core': '>=5.2.0 <6.0.0',
        },
      },
      {
        ...releaseDocument,
        conflicts: { 'dlc:daoyuan.bridge': '^1.0.0' },
      },
      {
        ...releaseDocument,
        package: { ...releaseDocument.package, displayName: 'Changed display name' },
      },
      {
        ...releaseDocument,
        summary: 'Changed summary',
      },
      {
        ...releaseDocument,
        tags: ['visual'],
      },
    ];
    for (const mismatched of mismatchedDocuments) {
      expect(() => assertReleaseDocumentMatchesIndexReleaseV1(
        availablePackage,
        '2.0.0',
        mismatched,
      )).toThrow(RegistrySnapshotLinkageVerificationError);
    }

    for (const count of [
      'worldbookEntries',
      'characterEntries',
      'regexEntries',
      'styles',
      'assets',
    ] as const) {
      const packageWithCountDrift = {
        ...availablePackage,
        releases: [{
          ...availablePackage.releases[0],
          counts: {
            ...availablePackage.releases[0].counts,
            [count]: availablePackage.releases[0].counts[count] + 1,
          },
        }, availablePackage.releases[1]],
      };
      expect(() => assertReleaseDocumentMatchesIndexReleaseV1(
        packageWithCountDrift,
        '2.0.0',
        releaseDocument,
      )).toThrow(RegistrySnapshotLinkageVerificationError);
    }
  });

  it('binds every asset locator to the ReleaseDocument locator release identity', () => {
    const assetSha256 = sha('f');
    const asset = {
      label: 'Cover',
      path: 'assets/cover.webp',
      pathname:
        `packages/018f0000-0000-7000-8000-000000000002/releases/2.0.0/assets/${assetSha256}.webp`,
      normalizerVersion: 'static-lossless-webp-v3',
      blobId: `sha256:${assetSha256}`,
      sha256: assetSha256,
      byteLength: 128,
      mediaType: 'image/webp',
      width: 64,
      height: 96,
      blurDataURL: 'data:image/webp;base64,AAAA',
    } as const;
    const documentWithAsset = {
      ...releaseDocument,
      assets: { [assetId]: asset },
    };
    expect(() => decodeReleaseDocumentWire({
      ...documentWithAsset,
      assets: {
        [assetId]: { ...asset, normalizerVersion: 'sharp-static-cover-webp-v1' },
      },
    })).toThrow();
    const packageWithAsset = {
      ...index.packages[0],
      releases: [{
        ...index.packages[0].releases[0],
        counts: { ...index.packages[0].releases[0].counts, assets: 1 },
      }, index.packages[0].releases[1]],
    };

    expect(assertReleaseDocumentMatchesIndexReleaseV1(
      packageWithAsset,
      '2.0.0',
      documentWithAsset,
    ).document.assets[assetId]).toEqual(asset);
    expect(() => assertReleaseDocumentMatchesIndexReleaseV1(
      packageWithAsset,
      '2.0.0',
      {
        ...documentWithAsset,
        assets: {
          [assetId]: {
            ...asset,
            pathname:
              `packages/018f0000-0000-7000-8000-000000000005/releases/2.0.0/assets/${assetSha256}.webp`,
          },
        },
      },
    )).toThrow(RegistrySnapshotLinkageVerificationError);
    expect(() => decodeReleaseDocumentWire({
      ...documentWithAsset,
      assets: {
        [assetId]: asset,
        [secondAssetId]: { ...asset, path: 'assets/second.webp' },
      },
    })).toThrow();
  });

  it('binds a package-shared asset locator to the ReleaseDocument package only', () => {
    const assetSha256 = sha('f');
    const asset = {
      label: 'Cover',
      path: 'assets/cover.webp',
      pathname: `packages/018f0000-0000-7000-8000-000000000002/assets/${assetSha256}.webp`,
      normalizerVersion: 'static-lossless-webp-v3',
      blobId: `sha256:${assetSha256}`,
      sha256: assetSha256,
      byteLength: 128,
      mediaType: 'image/webp',
      width: 64,
      height: 96,
      blurDataURL: 'data:image/webp;base64,AAAA',
    } as const;
    const { ordering: { worldbookOrder, regexOrder, styleOrder } } = releaseDocument;
    // Literal ReleaseDocument v4 wire beside a Manifest v4 build.
    const sharedDocument = {
      ...releaseDocument,
      schemaVersion: 4,
      contentVersion: 1,
      openingPresets: {},
      ordering: { worldbookOrder, regexOrder, styleOrder, openingPresetOrder: [] },
      assets: { [assetId]: asset },
    };
    const packageWithAsset = {
      ...index.packages[0],
      releases: [{
        ...index.packages[0].releases[0],
        counts: { ...index.packages[0].releases[0].counts, assets: 1 },
      }, index.packages[0].releases[1]],
    };

    const verified = assertReleaseDocumentMatchesIndexReleaseV1(packageWithAsset, '2.0.0', sharedDocument);
    expect(verified.document.schemaVersion).toBe(4);
    expect(verified.document.assets[assetId]).toEqual(asset);
    expect(() => assertReleaseDocumentMatchesIndexReleaseV1(packageWithAsset, '2.0.0', {
      ...sharedDocument,
      assets: {
        [assetId]: {
          ...asset,
          pathname: `packages/018f0000-0000-7000-8000-000000000005/assets/${assetSha256}.webp`,
        },
      },
    })).toThrow(RegistrySnapshotLinkageVerificationError);
  });

  it.each([
    ['snapshot descriptor', decodeRegistrySnapshotDescriptorWire, descriptor, 2],
    ['Registry Index', decodeRegistryIndexWire, index, 99],
    ['ReleaseDocument', decodeReleaseDocumentWire, releaseDocument, 5],
  ] as const)(
    'fails closed for an unknown future %s schema',
    (_name, decode, value, futureVersion) => {
      expect(() => decode({ ...value, schemaVersion: futureVersion })).toThrow(
        UnsupportedRegistryWireSchemaVersionError,
      );
    },
  );

  it('rejects unknown members at any cryptographic wire depth', () => {
    const unknownNestedMember = structuredClone(index) as unknown as {
      packages: Array<{ releases: Array<{ artifact: Record<string, unknown> }> }>;
    };
    unknownNestedMember.packages[0].releases[0].artifact.untrusted = true;
    expect(() => decodeRegistryIndexWire(unknownNestedMember)).toThrow();

    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      artifact: { ...releaseDocument.artifact, untrusted: true },
    })).toThrow();
  });

  it.each([
    [
      'Index',
      registryIndexPathnameSchemaV1,
      `workshop-static/registry/v1/indexes/${sha('a')}.json`,
      [
        `/workshop-static/registry/v1/indexes/${sha('a')}.json`,
        `https://cdn.example/workshop-static/registry/v1/indexes/${sha('a')}.json`,
        `workshop-static/registry/v1/indexes/${sha('A')}.json`,
        `workshop-static/registry/v1/indexes/${sha('a')}.json?download=1`,
        `workshop-static/registry/v1/indexes/${sha('a')}.json#current`,
        `workshop-static/registry/v1/indexes/../${sha('a')}.json`,
      ],
    ],
    [
      'ReleaseDocument',
      registryReleaseDocumentPathnameSchemaV1,
      `packages/${packageRecordId}/releases/2.0.0/release-document.json`,
      [
        `/packages/${packageRecordId}/releases/2.0.0/release-document.json`,
        `https://cdn.example/packages/${packageRecordId}/releases/2.0.0/release-document.json`,
        `packages/${packageRecordId.toUpperCase()}/releases/2.0.0/release-document.json`,
        `packages/${packageRecordId}//releases/2.0.0/release-document.json`,
        `packages/${packageRecordId}/../releases/2.0.0/release-document.json`,
        `packages\\${packageRecordId}\\releases\\2.0.0\\release-document.json`,
        `packages/${packageRecordId}/releases/2.0.0-beta.1/release-document.json`,
        `packages/${packageRecordId}/releases/2.0.0/release-document.json?download=1`,
        `packages/${packageRecordId}/releases/2.0.0/release-document.json#current`,
        `packages/${packageRecordId}/releases/2.0.0/artifact.dymod`,
      ],
    ],
    [
      'artifact',
      registryArtifactPathnameSchemaV1,
      `packages/${packageRecordId}/releases/2.0.0/artifact.dymod`,
      [
        `packages/${packageRecordId}/releases/2.0.0/release-document.json`,
        `packages/${packageRecordId}/releases/2.0.0/assets/${sha('a')}.webp`,
        `packages/${packageRecordId}/releases/02.0.0/artifact.dymod`,
        `packages/${packageRecordId}/releases/2.0.0/artifact.dymod?download=1`,
      ],
    ],
    [
      'asset',
      workshopDymodReleaseAssetPathnameSchemaV1,
      `packages/${packageRecordId}/releases/2.0.0/assets/${sha('a')}.webp`,
      [
        `packages/${packageRecordId}/releases/2.0.0/artifact.dymod`,
        `packages/${packageRecordId}/releases/2.0.0/assets/${sha('A')}.webp`,
        `packages/${packageRecordId}/releases/2.0.0/assets/${sha('a')}.png`,
        `packages/${packageRecordId}/releases/2.0.0/assets/${sha('a')}.webp#asset`,
      ],
    ],
  ] as const)('enforces the exact relative %s locator grammar and resource type', (
    _name,
    schema,
    validPathname,
    invalidPathnames,
  ) => {
    expect(schema.safeParse(validPathname).success).toBe(true);
    for (const invalidPathname of invalidPathnames) {
      expect(schema.safeParse(invalidPathname).success).toBe(false);
    }
  });

  it('keeps withdrawn tombstones minimal and ordered', () => {
    const tombstone = {
      packageId: 'dlc:daoyuan.protocol_fixture',
      availability: 'withdrawn',
      releases: [{
        version: '2.0.0',
        artifact: { sha256: sha('a') },
        dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
        conflicts: {},
      }, {
        version: '1.0.0',
        artifact: { sha256: sha('b') },
        dependencies: { 'daoyuan.core': '>=5.1.0 <6.0.0' },
        conflicts: {},
      }],
    } as const;
    expect(decodeRegistryIndexWire({
      schemaVersion: 1,
      cardManifests: [],
      packages: [tombstone],
    }).packages[0]).toEqual(tombstone);
    for (const nonMinimalPackage of [
      { ...tombstone, type: 'dlc' },
      { ...tombstone, publisher: null },
    ]) {
      expect(() => decodeRegistryIndexWire({
        schemaVersion: 1,
        cardManifests: [],
        packages: [nonMinimalPackage],
      })).toThrow();
    }

    for (const nonMinimalRelease of [
      { ...tombstone.releases[0], availability: 'yanked' },
      { ...tombstone.releases[0], displayName: 'Withdrawn release' },
      { ...tombstone.releases[0], summary: 'Withdrawn release summary' },
      { ...tombstone.releases[0], publishedAt: '2026-07-20T00:00:00.000Z' },
      { ...tombstone.releases[0], counts: index.packages[0].releases[0].counts },
      { ...tombstone.releases[0], releaseDocument: releaseDocumentLocator },
      {
        ...tombstone.releases[0],
        artifact: { ...tombstone.releases[0].artifact, byteLength: 1 },
      },
    ]) {
      expect(() => decodeRegistryIndexWire({
        schemaVersion: 1,
        cardManifests: [],
        packages: [{
          ...tombstone,
          releases: [nonMinimalRelease, tombstone.releases[1]],
        }],
      })).toThrow();
    }
    expect(() => decodeRegistryIndexWire({
      schemaVersion: 1,
      cardManifests: [],
      packages: [{ ...tombstone, releases: [...tombstone.releases].reverse() }],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      schemaVersion: 1,
      cardManifests: [],
      packages: [{
        ...tombstone,
        releases: [tombstone.releases[0], tombstone.releases[0]],
      }],
    })).toThrow();
  });

  it('enforces package publisher ownership and one global MOD publisher projection', () => {
    const dlcPackage = {
      ...index.packages[0],
      packageId: 'dlc:daoyuan.protocol_fixture',
      type: 'dlc',
      publisher: null,
    } as const;
    expect(decodeRegistryIndexWire({
      ...index,
      packages: [dlcPackage],
    }).packages[0]).toMatchObject({
      type: 'dlc',
      publisher: null,
    });
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{ ...dlcPackage, publisher: index.packages[0].publisher }],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        publisher: {
          ...index.packages[0].publisher,
          publisherId: `pub_v1_${'b'.repeat(32)}`,
        },
      }],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        packageId: `mod:${publisherId}.alpha`,
        publisher: {
          ...index.packages[0].publisher,
          currentDisplayName: 'Conflicting publisher name',
        },
      }, index.packages[0]],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        publisher: {
          ...index.packages[0].publisher,
          currentAvatarUrl: 'https://cdn.example/avatar.webp',
        },
      }],
    })).toThrow();
  });

  it('rejects release, package, entry, and locator ordering drift', () => {
    const laterPackage = {
      ...index.packages[0],
      packageId: `mod:${publisherId}.z_fixture`,
    } as const;
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [laterPackage, index.packages[0]],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [index.packages[0], index.packages[0]],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        releases: [...index.packages[0].releases].reverse(),
      }],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        releases: [
          index.packages[0].releases[0],
          index.packages[0].releases[0],
        ],
      }],
    })).toThrow();
    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      ordering: {
        ...releaseDocument.ordering,
        regexOrder: [entryId, entryId],
      },
    })).toThrow();
    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      ordering: { ...releaseDocument.ordering, regexOrder: [] },
    })).toThrow();
    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      ordering: {
        ...releaseDocument.ordering,
        worldbookOrder: [entryId],
        regexOrder: [],
      },
    })).toThrow();
    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      ordering: { ...releaseDocument.ordering, styleOrder: [] },
      styles: { 'assets/theme.css': '.fixture { color: white; }' },
    })).toThrow();
    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      ordering: {
        ...releaseDocument.ordering,
        styleOrder: ['assets/theme.css', 'assets/theme.css'],
      },
      styles: { 'assets/theme.css': '.fixture { color: white; }' },
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        releases: [{
          ...index.packages[0].releases[0],
          counts: {
            ...index.packages[0].releases[0].counts,
            dependencies: 2,
          },
        }, index.packages[0].releases[1]],
      }],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        releases: [{
          ...index.packages[0].releases[0],
          counts: {
            ...index.packages[0].releases[0].counts,
            conflicts: 1,
          },
        }, index.packages[0].releases[1]],
      }],
    })).toThrow();
    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      entries: {
        [entryId]: {
          ...releaseDocument.entries[entryId],
          defaultEnabled: false,
        },
      },
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        releases: [{
          ...index.packages[0].releases[0],
          releaseDocument: {
            ...index.packages[0].releases[0].releaseDocument,
            pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/2.0.0/release-document.json?download=1',
          },
        }, index.packages[0].releases[1]],
      }],
    })).toThrow();
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        releases: [{
          ...index.packages[0].releases[0],
          artifact: {
            ...index.packages[0].releases[0].artifact,
            pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/artifact.dymod',
          },
        }, index.packages[0].releases[1]],
      }],
    })).toThrow();
  });

  it('binds the descriptor to the independent RegistrySnapshot signature domain', () => {
    const protectedMessage = createRegistrySnapshotProtectedSignatureBytesV1(descriptor);
    const parsed = JSON.parse(protectedMessage.canonicalJson) as {
      context: string;
      keyId: string;
      payload: { generation: string };
    };

    expect(parsed.context).toBe(REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT);
    expect(parsed.context).not.toBe('daoyuan.workshop.dymod');
    expect(parsed.keyId).toBe(descriptor.signature.keyId);
    expect(parsed.payload.generation).toBe(descriptor.generation);
    expect(
      createRegistrySnapshotProtectedSignatureBytesV1({
        ...descriptor,
        generation: '9007199254740993',
      }).canonicalJson,
    ).not.toBe(protectedMessage.canonicalJson);
  });

  it('builds the same protected bytes from a strict unsigned payload', () => {
    const unsignedPayload = {
      trustDomain: descriptor.trustDomain,
      generation: descriptor.generation,
      createdAt: descriptor.createdAt,
      expiresAt: descriptor.expiresAt,
      contentBaseUrl: descriptor.contentBaseUrl,
      indexPath: descriptor.indexPath,
      indexSha256: descriptor.indexSha256,
      indexByteLength: descriptor.indexByteLength,
    };
    const fromUnsigned = createRegistrySnapshotPayloadSignatureBytesV1(
      unsignedPayload,
      descriptor.signature.keyId,
    );

    expect(fromUnsigned.canonicalJson).toBe(
      createRegistrySnapshotProtectedSignatureBytesV1(descriptor).canonicalJson,
    );
    expect(() => createRegistrySnapshotPayloadSignatureBytesV1(
      { ...unsignedPayload, unsignedAddition: true },
      descriptor.signature.keyId,
    )).toThrow();
    expect(() => createRegistrySnapshotPayloadSignatureBytesV1(
      { ...unsignedPayload, expiresAt: '2026-07-26T00:00:00.000Z' },
      descriptor.signature.keyId,
    )).toThrow();
  });

  it('verifies a real Ed25519 signature only against the preselected build trust root', async () => {
    const signed = await createSignedDescriptor();
    const trustedKey = {
      trustDomain: 'preview',
      keyId: signed.descriptor.signature.keyId,
      rawPublicKey: signed.rawPublicKey,
    } as const;

    await expect(verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
      signed.descriptor,
      trustedKey,
    )).resolves.toEqual(signed.descriptor);
    await expect(verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
      { ...signed.descriptor, generation: '9007199254740993' },
      trustedKey,
    )).rejects.toBeInstanceOf(RegistrySnapshotSignatureVerificationError);
    await expect(verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
      { ...signed.descriptor, trustDomain: 'production' },
      trustedKey,
    )).rejects.toBeInstanceOf(RegistrySnapshotSignatureVerificationError);
    await expect(verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
      signed.descriptor,
      { ...trustedKey, rawPublicKey: new Uint8Array(32) },
    )).rejects.toBeInstanceOf(RegistrySnapshotSignatureVerificationError);
  });

  it('protects every descriptor acceptance field with the Ed25519 signature', async () => {
    const signed = await createSignedDescriptor();
    const trustedKey = {
      trustDomain: signed.descriptor.trustDomain,
      keyId: signed.descriptor.signature.keyId,
      rawPublicKey: signed.rawPublicKey,
    } as const;
    const otherIndexSha256 = sha('f');
    const cases: readonly Readonly<{
      descriptor: unknown;
      key: RegistrySnapshotSignatureVerificationKey;
    }>[] = [{
      descriptor: { ...signed.descriptor, generation: '9007199254740993' },
      key: trustedKey,
    }, {
      descriptor: {
        ...signed.descriptor,
        createdAt: '2026-07-21T00:00:00.000Z',
        expiresAt: '2026-07-28T00:00:00.000Z',
      },
      key: trustedKey,
    }, {
      descriptor: {
        ...signed.descriptor,
        contentBaseUrl: 'https://other-workshop-content.example/',
      },
      key: trustedKey,
    }, {
      descriptor: {
        ...signed.descriptor,
        indexPath: `workshop-static/registry/v1/indexes/${otherIndexSha256}.json`,
        indexSha256: otherIndexSha256,
      },
      key: trustedKey,
    }, {
      descriptor: {
        ...signed.descriptor,
        indexByteLength: signed.descriptor.indexByteLength + 1,
      },
      key: trustedKey,
    }, {
      descriptor: { ...signed.descriptor, trustDomain: 'production' as const },
      key: { ...trustedKey, trustDomain: 'production' as const },
    }, {
      descriptor: {
        ...signed.descriptor,
        signature: {
          ...signed.descriptor.signature,
          keyId: 'workshop-preview-v2',
        },
      },
      key: { ...trustedKey, keyId: 'workshop-preview-v2' },
    }];

    for (const testCase of cases) {
      await expect(verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
        testCase.descriptor,
        testCase.key,
      )).rejects.toBeInstanceOf(RegistrySnapshotSignatureVerificationError);
    }
  });

  it('rejects descriptor-provided key material and non-canonical signature encoding', async () => {
    const signed = await createSignedDescriptor();
    expect(() => decodeRegistrySnapshotDescriptorWire({
      ...signed.descriptor,
      publicKey: encodeBase64Url(signed.rawPublicKey),
    })).toThrow();
    expect(() => decodeRegistrySnapshotDescriptorWire({
      ...signed.descriptor,
      signature: {
        ...signed.descriptor.signature,
        value: `${signed.descriptor.signature.value}=`,
      },
    })).toThrow();
  });

  it('requires the fixed seven-day validity and hash-addressed Index pathname', () => {
    expect(() => decodeRegistrySnapshotDescriptorWire({
      ...descriptor,
      expiresAt: '2026-07-26T00:00:00.000Z',
    })).toThrow();
    expect(() => decodeRegistrySnapshotDescriptorWire({
      ...descriptor,
      indexPath: 'workshop-static/registry/v1/indexes/not-the-index-hash.json',
    })).toThrow();
    expect(() => decodeRegistrySnapshotDescriptorWire({
      ...descriptor,
      contentBaseUrl: `https://example.com/${'a'.repeat(2_048)}/`,
    })).toThrow();
  });

  it('keeps signature verification separate from the pure freshness boundary', () => {
    const createdAt = Date.parse(descriptor.createdAt);
    const expiresAt = Date.parse(descriptor.expiresAt);

    expect(assertRegistrySnapshotDescriptorFreshAtV1(descriptor, createdAt)).toEqual(
      descriptor,
    );
    expect(assertRegistrySnapshotDescriptorFreshAtV1(descriptor, expiresAt - 1)).toEqual(
      descriptor,
    );
    expect(() => assertRegistrySnapshotDescriptorFreshAtV1(
      descriptor,
      createdAt - 1,
    )).toThrow(RegistrySnapshotFreshnessError);
    expect(() => assertRegistrySnapshotDescriptorFreshAtV1(
      descriptor,
      expiresAt,
    )).toThrow(RegistrySnapshotFreshnessError);
    for (const invalidObservedAt of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      createdAt + 0.5,
      Number.MAX_SAFE_INTEGER + 1,
    ]) {
      expect(() => assertRegistrySnapshotDescriptorFreshAtV1(
        descriptor,
        invalidObservedAt,
      )).toThrow(TypeError);
    }
  });

  it('produces stable RFC 8785 canonical identities independent of object insertion order', async () => {
    const currentIndex = index;
    const reorderedIndex = {
      packages: currentIndex.packages,
      cardManifests: currentIndex.cardManifests,
      schemaVersion: currentIndex.schemaVersion,
    };
    const [first, second, documentIdentity] = await Promise.all([
      identifyRegistryIndex(currentIndex),
      identifyRegistryIndex(reorderedIndex),
      identifyReleaseDocument(releaseDocument),
    ]);

    expect(first.canonicalJson).toBe(second.canonicalJson);
    expect(first.sha256).toBe(second.sha256);
    expect(first.sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(first.byteLength).toBe(first.bytes.byteLength);
    expect(documentIdentity.sha256).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('rejects yanked artifact locators while retaining ReleaseDocument locators', () => {
    const yankedWithInstallLocator = structuredClone(index);
    Object.assign(yankedWithInstallLocator.packages[0].releases[1].artifact, {
      pathname: 'packages/018f0000-0000-7000-8000-000000000002/releases/1.0.0/artifact.dymod',
    });
    expect(() => decodeRegistryIndexWire(yankedWithInstallLocator)).toThrow();
    expect(index.packages[0].releases[1].releaseDocument.pathname).toContain(
      '/1.0.0/release-document.json',
    );
  });

  it('accepts the per-package release cap and rejects cap + 1', () => {
    const releaseCount = REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE;
    const releaseForVersion = (version: string) => ({
        ...index.packages[0].releases[0],
        version,
        releaseDocument: {
          ...index.packages[0].releases[0].releaseDocument,
          pathname: `packages/018f0000-0000-7000-8000-000000000002/releases/${version}/release-document.json`,
        },
      });
    const releases = Array.from(
      { length: releaseCount },
      (_, indexPosition) => releaseForVersion(`${releaseCount - indexPosition}.0.0`),
    );
    expect(decodeRegistryIndexWire({
      ...index,
      packages: [{ ...index.packages[0], releases }],
    }).packages[0].releases).toHaveLength(releaseCount);
    expect(() => decodeRegistryIndexWire({
      ...index,
      packages: [{
        ...index.packages[0],
        releases: Array.from(
          { length: REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE + 1 },
          (_, indexPosition) => releaseForVersion(
            `${REGISTRY_INDEX_MAX_RELEASES_PER_PACKAGE + 1 - indexPosition}.0.0`,
          ),
        ),
      }],
    })).toThrow();
  });

  it('rejects a ReleaseDocument above the canonical uncompressed byte cap', () => {
    expect(() => decodeReleaseDocumentWire({
      ...releaseDocument,
      readme: 'x'.repeat(RELEASE_DOCUMENT_MAX_CANONICAL_BYTES),
    })).toThrow();
  });
});

import { generateKeyPairSync, sign } from 'node:crypto';

import { createDymodTestWorldbook, createTestReplacementRegex } from '@daoyuan/domain/mod-content/testing/fixtures';
import { identifyReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  decodeRegistryIndexWire,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_DISCOVERY_PATH_V1,
  registryIndexPathnameV1,
  REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/authority';

const PUBLIC_BLOB_ORIGIN = 'https://workshop-http-semantics.invalid';
const CONTENT_BASE_URL = `${PUBLIC_BLOB_ORIGIN}/`;
const KEY_ID = 'workshop-http-semantics-v1';
export const PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID =
  `pub_v1_${'a'.repeat(32)}`;
const PACKAGE_RECORD_ID = '018f0000-0000-7000-8000-000000000001';

export const PUBLIC_ROUTE_FIXTURE_PACKAGE_ID =
  `mod:${PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID}.http_semantics`;
export const PUBLIC_ROUTE_MISSING_PACKAGE_ID =
  `mod:pub_v1_${'b'.repeat(32)}.missing_package`;
export const PUBLIC_ROUTE_MISSING_PUBLISHER_ID =
  `pub_v1_${'b'.repeat(32)}`;
export const PUBLIC_ROUTE_MISSING_RELEASE_VERSION = '9.9.9';

export type SignedPublicRouteRegistryFixture = Readonly<{
  contentBaseUrl: string;
  currentPathname: string;
  descriptorBytes: Uint8Array;
  indexBytes: Uint8Array;
  indexPathname: string;
  trustedPublicKeyRegistry: string;
}>;

type SignedPublicRouteRegistryFixtureOptions = Readonly<{
  directoryPackageCount?: number;
}>;

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

const worldbookId = 'entry_018f0000-0000-7000-8000-000000000001';
const regexId = 'entry_018f0000-0000-7000-8000-000000000002';

/** Derive the same public bytes in the signer and the local content origin, without a second fixture file. */
function fixtureDocument(packageId: string, release: Readonly<{
  displayName: string;
  summary: string;
  tags: readonly string[];
}>) {
  return {
    schemaVersion: 1,
    package: {
      type: 'mod', id: packageId, name: packageId.slice('mod:'.length),
      publisherId: PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID, version: '1.0.0', displayName: release.displayName,
    },
    summary: release.summary,
    tags: release.tags,
    artifact: { sha256: 'a'.repeat(64), byteLength: 2_048, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE },
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    entries: {
      [worldbookId]: {
        type: 'worldbook', defaultEnabled: true,
        content: {
          displayName: 'Harbour records', images: [],
          worldbook: { ...createDymodTestWorldbook(), keys: packageId === PUBLIC_ROUTE_FIXTURE_PACKAGE_ID ? ['lighthouse'] : [] },
        },
      },
      [regexId]: { type: 'regex', defaultEnabled: false, content: createTestReplacementRegex().regexContent },
    },
    ordering: { worldbookOrder: [worldbookId], regexOrder: [regexId], styleOrder: [] },
    readme: '## Harbour guide',
    assets: {}, styles: {},
  } as const;
}

export async function publicRouteFixtureDocuments(fixture: SignedPublicRouteRegistryFixture) {
  const index = decodeRegistryIndexWire(JSON.parse(Buffer.from(fixture.indexBytes).toString('utf8')) as unknown);
  const documents = new Map<string, Uint8Array>();
  for (const pkg of index.packages) {
    if (pkg.availability === 'withdrawn') continue;
    for (const release of pkg.releases) {
      const document = await identifyReleaseDocument(fixtureDocument(pkg.packageId, release));
      documents.set(new URL(release.releaseDocument.pathname, fixture.contentBaseUrl).href, document.bytes);
    }
  }
  return documents;
}

async function createFixturePackage(index: number, fixtureIdentity: string) {
  const isControlPackage = index === 0;
  const packageId = isControlPackage
    ? PUBLIC_ROUTE_FIXTURE_PACKAGE_ID
    : `mod:${PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID}.layout_${String(index).padStart(2, '0')}`;
  const recordId = isControlPackage
    ? PACKAGE_RECORD_ID
    : `018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`;

  const document = fixtureDocument(packageId, {
    displayName: isControlPackage ? 'HTTP semantics fixture' : `Variable-height directory fixture ${index}`,
    summary: `Local HTTP semantics fixture ${fixtureIdentity}`,
    tags: isControlPackage ? [] : index % 2 === 0 ? ['story', 'character', 'gameplay', 'other'] : ['story'],
  });
  const { sha256, byteLength } = await identifyReleaseDocument(document);
  return {
    packageId,
    type: 'mod',
    availability: 'available',
    publisher: {
      publisherId: PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID,
      currentDisplayName: 'HTTP semantics fixture',
      currentAvatarUrl: null,
    },
    releases: [{
      version: document.package.version,
      availability: 'available',
      displayName: document.package.displayName,
      summary: document.summary,
      tags: document.tags,
      publishedAt: '2026-07-27T00:00:00.000Z',
      counts: {
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: 1,
        characterEntries: 0,
        regexEntries: 1,
        styles: 0,
        assets: 0,
      },
      dependencies: document.dependencies,
      conflicts: document.conflicts,
      artifact: document.artifact,
      releaseDocument: {
        pathname: `packages/${recordId}/releases/1.0.0/release-document.json`,
        sha256,
        byteLength,
        mediaType: 'application/json',
      },
      thumbnail: null,
    }],
  } as const;
}

export async function createSignedPublicRouteRegistryFixture({
  directoryPackageCount = 1,
}: SignedPublicRouteRegistryFixtureOptions = {}):
Promise<SignedPublicRouteRegistryFixture> {
  if (
    !Number.isSafeInteger(directoryPackageCount)
    || directoryPackageCount < 1
    || directoryPackageCount > 30
  ) {
    throw new TypeError('Directory fixture package count must be between 1 and 30');
  }
  const keyPair = generateKeyPairSync('ed25519');
  const rawPublicKey = new Uint8Array(
    keyPair.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32),
  );
  const createdAtEpochMilliseconds = Date.now() - 60_000;
  const fixtureIdentity = new Date(
    createdAtEpochMilliseconds,
  ).toISOString();
  const index = {
    schemaVersion: 1,
    cardManifests: [],
    packages: await Promise.all(Array.from(
      { length: directoryPackageCount },
      (_, index) => createFixturePackage(index, fixtureIdentity),
    )),
  } as const;
  const indexIdentity = await identifyRegistryIndex(index);
  const unsignedDescriptor = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '1',
    createdAt: new Date(createdAtEpochMilliseconds).toISOString(),
    expiresAt: new Date(
      createdAtEpochMilliseconds
        + REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
    ).toISOString(),
    contentBaseUrl: CONTENT_BASE_URL,
    indexPath: registryIndexPathnameV1(indexIdentity.sha256),
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId: KEY_ID,
      value: 'A'.repeat(86),
    },
  } as const;
  const signature = new Uint8Array(sign(
    null,
    createRegistrySnapshotProtectedSignatureBytesV1(unsignedDescriptor).bytes,
    keyPair.privateKey,
  ));
  const descriptorBytes = encodeRegistryCanonicalJson(
    registrySnapshotDescriptorWireSchemaV1,
    {
      ...unsignedDescriptor,
      signature: {
        ...unsignedDescriptor.signature,
        value: base64Url(signature),
      },
    },
  ).bytes;

  return Object.freeze({
    contentBaseUrl: CONTENT_BASE_URL,
    currentPathname: REGISTRY_DISCOVERY_PATH_V1,
    descriptorBytes,
    indexBytes: indexIdentity.bytes,
    indexPathname: `/${unsignedDescriptor.indexPath}`,
    trustedPublicKeyRegistry: JSON.stringify({
      schemaVersion: 1,
      data: {
        trustDomain: 'preview',
        keys: {
          [KEY_ID]: {
            algorithm: 'Ed25519',
            format: 'raw',
            encoding: 'base64url',
            value: base64Url(rawPublicKey),
          },
        },
      },
    }),
  });
}

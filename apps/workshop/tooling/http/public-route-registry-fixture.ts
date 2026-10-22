import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
  createRegistrySnapshotProtectedSignatureBytesV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
  registrySnapshotDescriptorWireSchemaV1,
} from '@/modules/registry/domain';

const PUBLIC_BLOB_ORIGIN = 'https://workshop-http-semantics.invalid';
const CONTENT_BASE_URL = `${PUBLIC_BLOB_ORIGIN}/`;
const CURRENT_PATHNAME = '/workshop-static/registry/v1/current.json';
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

function createFixturePackage(index: number, fixtureIdentity: string) {
  const isControlPackage = index === 0;
  const packageId = isControlPackage
    ? PUBLIC_ROUTE_FIXTURE_PACKAGE_ID
    : `mod:${PUBLIC_ROUTE_FIXTURE_PUBLISHER_ID}.layout_${String(index).padStart(2, '0')}`;
  const recordId = isControlPackage
    ? PACKAGE_RECORD_ID
    : `018f0000-0000-7000-8000-${String(index + 1).padStart(12, '0')}`;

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
      version: '1.0.0',
      availability: 'available',
      displayName: isControlPackage
        ? 'HTTP semantics fixture'
        : `Variable-height directory fixture ${index}`,
      summary: `Local HTTP semantics fixture ${fixtureIdentity}`,
      tags: isControlPackage
        ? []
        : index % 2 === 0
          ? ['story', 'character', 'gameplay', 'other']
          : ['story'],
      publishedAt: '2026-07-27T00:00:00.000Z',
      counts: {
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: 1,
        characterEntries: 0,
        regexEntries: 0,
        styles: 0,
        assets: 0,
      },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      artifact: {
        sha256: 'a'.repeat(64),
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      releaseDocument: {
        pathname: `packages/${recordId}/releases/1.0.0/release-document.json`,
        sha256: 'b'.repeat(64),
        byteLength: 1_024,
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
  const keyPair = await globalThis.crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) {
    throw new TypeError('Expected an Ed25519 key pair');
  }
  const rawPublicKey = new Uint8Array(
    await globalThis.crypto.subtle.exportKey('raw', keyPair.publicKey),
  );
  const createdAtEpochMilliseconds = Date.now() - 60_000;
  const fixtureIdentity = new Date(
    createdAtEpochMilliseconds,
  ).toISOString();
  const index = {
    schemaVersion: 1,
    cardManifests: [],
    packages: Array.from(
      { length: directoryPackageCount },
      (_, index) => createFixturePackage(index, fixtureIdentity),
    ),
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
    indexPath:
      `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId: KEY_ID,
      value: 'A'.repeat(86),
    },
  } as const;
  const signature = new Uint8Array(await globalThis.crypto.subtle.sign(
    { name: 'Ed25519' },
    keyPair.privateKey,
    Uint8Array.from(
      createRegistrySnapshotProtectedSignatureBytesV1(unsignedDescriptor).bytes,
    ).buffer,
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
    currentPathname: CURRENT_PATHNAME,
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

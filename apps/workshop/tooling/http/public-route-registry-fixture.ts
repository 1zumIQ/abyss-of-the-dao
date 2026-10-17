import { createServer, type ServerResponse } from 'node:http';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
  createRegistrySnapshotProtectedSignatureBytesV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
  registrySnapshotDescriptorWireSchemaV1,
} from '@/modules/registry/domain';

const HOST = '127.0.0.1';
const PUBLIC_BLOB_ORIGIN = 'https://workshop-http-semantics.invalid';
const CONTENT_BASE_URL = `${PUBLIC_BLOB_ORIGIN}/`;
const CURRENT_PATHNAME = '/workshop-static/registry/v1/current.json';
const KEY_ID = 'workshop-http-semantics-v1';
const PRIVATE_BLOB_ORIGIN =
  'https://httpsemanticsprivate.private.blob.vercel-storage.com';
const PRIVATE_BLOB_TOKEN =
  'vercel_blob_rw_httpsemanticsprivate_not-a-credential';
const PUBLIC_BLOB_TOKEN =
  'vercel_blob_rw_httpsemanticspublic_not-a-credential';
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
export const PUBLIC_ROUTE_UPDATED_PUBLISHER_NAME = 'Updated HTTP semantics publisher';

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
  createdAtEpochMilliseconds?: number;
  generation?: '1' | '2';
  publisherDisplayName?: string;
  signingKeyPair?: CryptoKeyPair;
}>;

type FixtureMetrics = Readonly<{
  currentReads: number;
  indexReads: number;
  unexpectedRequests: number;
}>;

export type PublicRouteRegistryFixture = Readonly<{
  origin: URL;
  targetOrigins: readonly [string, string];
  environment: Readonly<Record<string, string>>;
  metrics(): FixtureMetrics;
  close(): Promise<void>;
}>;

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64url');
}

function respondJson(
  response: ServerResponse,
  bytes: Uint8Array,
  etag: string,
): void {
  response.writeHead(200, {
    'cache-control': 'no-store',
    'content-disposition': 'inline',
    'content-length': String(bytes.byteLength),
    'content-type': 'application/json',
    etag,
    'last-modified': 'Sun, 27 Jul 2026 00:00:00 GMT',
    'x-content-type-options': 'nosniff',
  });
  response.end(Buffer.from(bytes));
}

function createFixturePackage(index: number, fixtureIdentity: string, publisherDisplayName: string) {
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
      currentDisplayName: publisherDisplayName,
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
  createdAtEpochMilliseconds = Date.now() - 60_000,
  generation = '1',
  publisherDisplayName = 'HTTP semantics fixture',
  signingKeyPair,
}: SignedPublicRouteRegistryFixtureOptions = {}):
Promise<SignedPublicRouteRegistryFixture> {
  if (
    !Number.isSafeInteger(directoryPackageCount)
    || directoryPackageCount < 1
    || directoryPackageCount > 30
  ) {
    throw new TypeError('Directory fixture package count must be between 1 and 30');
  }
  const keyPair = signingKeyPair ?? await globalThis.crypto.subtle.generateKey(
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
  const fixtureIdentity = new Date(
    createdAtEpochMilliseconds,
  ).toISOString();
  const index = {
    schemaVersion: 1,
    cardManifests: [],
    packages: Array.from(
      { length: directoryPackageCount },
      (_, index) => createFixturePackage(index, fixtureIdentity, publisherDisplayName),
    ),
  } as const;
  const indexIdentity = await identifyRegistryIndex(index);
  const unsignedDescriptor = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation,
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

export async function startPublicRouteRegistryFixture(
  signedFixture?: SignedPublicRouteRegistryFixture,
): Promise<PublicRouteRegistryFixture> {
  const fixture = signedFixture
    ?? await createSignedPublicRouteRegistryFixture();
  let currentReads = 0;
  let indexReads = 0;
  let unexpectedRequests = 0;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', `http://${HOST}`);
    if (
      request.method === 'GET'
      && url.pathname === CURRENT_PATHNAME
      && request.headers.authorization === `Bearer ${PRIVATE_BLOB_TOKEN}`
    ) {
      currentReads += 1;
      respondJson(response, fixture.descriptorBytes, '"fixture-current"');
      return;
    }
    if (request.method === 'GET' && url.pathname === fixture.indexPathname) {
      indexReads += 1;
      respondJson(
        response,
        fixture.indexBytes,
        `"${fixture.indexPathname.slice(-69, -5)}"`,
      );
      return;
    }
    unexpectedRequests += 1;
    response.writeHead(404, {
      'cache-control': 'no-store',
      'content-length': '0',
    });
    response.end();
  });

  await new Promise<void>((resolve, reject) => {
    const fail = (error: Error) => {
      server.off('listening', ready);
      reject(error);
    };
    const ready = () => {
      server.off('error', fail);
      resolve();
    };
    server.once('error', fail);
    server.once('listening', ready);
    server.listen(0, HOST);
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('Failed to start the Registry HTTP fixture');
  }
  const origin = new URL(`http://${HOST}:${address.port}/`);

  return Object.freeze({
    origin,
    targetOrigins: [PRIVATE_BLOB_ORIGIN, PUBLIC_BLOB_ORIGIN],
    environment: {
      BLOB_PRIVATE_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: PRIVATE_BLOB_TOKEN,
      BLOB_PUBLIC_WORKSHOP_PREVIEW_READ_WRITE_TOKEN: PUBLIC_BLOB_TOKEN,
      DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY:
        fixture.trustedPublicKeyRegistry,
      DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: PUBLIC_BLOB_ORIGIN,
      NODE_ENV: 'development',
      VERCEL_ENV: 'development',
    },
    metrics: () => Object.freeze({
      currentReads,
      indexReads,
      unexpectedRequests,
    }),
    close: async () => {
      server.closeAllConnections();
      if (!server.listening) return;
      await new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    },
  });
}

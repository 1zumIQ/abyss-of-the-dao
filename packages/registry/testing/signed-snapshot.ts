import { createHash } from 'node:crypto';

import { nativeSubtleForTest } from '@daoyuan/crypto/testing/native-subtle';
import { encodeBase64Url } from '@daoyuan/schema/base64';
import {
  createRegistrySnapshotProtectedSignatureBytesV1,
  encodeRegistryCanonicalJson,
  identifyRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotDescriptorWireSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';

export const contentBaseUrl = 'https://workshop-content.example/';
export const keyId = 'workshop-preview-reader-v1';
export const emptyIndex = {
  schemaVersion: 1,
  cardManifests: [],
  packages: [],
} as const;

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function createSignedChain(
  descriptorOverrides: Partial<RegistrySnapshotDescriptorWireV1> = {},
  indexBytesOverride?: Uint8Array,
  signingKeyPair?: CryptoKeyPair,
) {
  const keyPair = signingKeyPair ?? await nativeSubtleForTest().generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  );
  if (!('privateKey' in keyPair)) throw new TypeError('Expected an Ed25519 key pair');

  const indexIdentity = indexBytesOverride
    ? Object.freeze({
      bytes: Uint8Array.from(indexBytesOverride),
      byteLength: indexBytesOverride.byteLength,
      sha256: sha256(indexBytesOverride),
    })
    : await identifyRegistryIndex(emptyIndex);
  const unsignedDescriptor = {
    schemaVersion: 1,
    trustDomain: 'preview',
    generation: '42',
    createdAt: '2026-07-20T00:00:00.000Z',
    expiresAt: '2026-07-27T00:00:00.000Z',
    contentBaseUrl,
    indexPath: `workshop-static/registry/v1/indexes/${indexIdentity.sha256}.json`,
    indexSha256: indexIdentity.sha256,
    indexByteLength: indexIdentity.byteLength,
    signature: {
      algorithm: 'Ed25519',
      keyId,
      value: 'A'.repeat(86),
    },
    ...descriptorOverrides,
  } satisfies RegistrySnapshotDescriptorWireV1;
  const signature = new Uint8Array(await nativeSubtleForTest().sign(
    { name: 'Ed25519' },
    keyPair.privateKey,
    Uint8Array.from(
      createRegistrySnapshotProtectedSignatureBytesV1(unsignedDescriptor).bytes,
    ).buffer,
  ));
  const descriptor = {
    ...unsignedDescriptor,
    signature: { ...unsignedDescriptor.signature, value: encodeBase64Url(signature) },
  } satisfies RegistrySnapshotDescriptorWireV1;
  const descriptorIdentity = encodeRegistryCanonicalJson(
    registrySnapshotDescriptorWireSchemaV1,
    descriptor,
  );
  const descriptorSha256 = sha256(descriptorIdentity.bytes);
  const rawPublicKey = new Uint8Array(await nativeSubtleForTest().exportKey(
    'raw',
    keyPair.publicKey,
  ));

  return Object.freeze({
    descriptor,
    descriptorBytes: descriptorIdentity.bytes,
    descriptorSha256,
    currentEtag: `"${descriptorSha256}"`,
    indexBytes: indexIdentity.bytes,
    indexUrl: `${contentBaseUrl}${descriptor.indexPath}`,
    rawPublicKey,
    keyPair,
  });
}

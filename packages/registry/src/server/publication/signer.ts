import 'server-only';

import {
  createHash,
  KeyObject,
  sign as signEd25519,
} from 'node:crypto';

import * as z from 'zod';

import type { DymodSigningKey } from '@daoyuan/domain/dymod/signing';
import {
  type RegistryTrustDomain,
  createRegistrySnapshotPayloadSignatureBytesV1,
  decodeRegistrySnapshotDescriptorWire,
  encodeRegistryCanonicalJson,
  type RegistryCanonicalIdentity,
} from '@daoyuan/domain/registry/snapshot';
import { registryIndexPathnameV1, REGISTRY_INDEX_MAX_CANONICAL_BYTES, REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS, RegistrySnapshotDescriptorSchemaVersion, registryByteLengthSchema, registryContentBaseUrlSchema, registryGenerationSchema, registrySha256Schema, registrySignatureSchemaV1, registryTrustDomainSchema, registrySnapshotDescriptorWireSchemaV1, type RegistrySnapshotDescriptorWireV1 } from '@daoyuan/domain/registry/authority';

const registrySnapshotDescriptorSigningInputSchemaV1 = z.strictObject({
  trustDomain: registryTrustDomainSchema,
  generation: registryGenerationSchema,
  createdAtEpochMilliseconds: z.number().int().safe(),
  contentBaseUrl: registryContentBaseUrlSchema,
  indexIdentity: z.strictObject({
    sha256: registrySha256Schema,
    byteLength: registryByteLengthSchema.max(REGISTRY_INDEX_MAX_CANONICAL_BYTES),
  }),
});

export type RegistrySnapshotDescriptorSigningInputV1 = z.infer<
  typeof registrySnapshotDescriptorSigningInputSchemaV1
>;

type SignedRegistrySnapshotDescriptorV1 = Readonly<{
  descriptor: RegistrySnapshotDescriptorWireV1;
  identity: RegistryCanonicalIdentity;
}>;

type RegistrySnapshotDescriptorSignerV1 = Readonly<{
  trustDomain: RegistryTrustDomain;
  keyId: string;
  sign(input: RegistrySnapshotDescriptorSigningInputV1): SignedRegistrySnapshotDescriptorV1;
}>;

function assertPrivateEd25519Key(input: unknown): asserts input is KeyObject {
  if (
    !(input instanceof KeyObject)
    || input.type !== 'private'
    || input.asymmetricKeyType !== 'ed25519'
  ) {
    throw new TypeError('Expected an Ed25519 private RegistrySnapshot signing key');
  }
}

function toCanonicalIsoDate(epochMilliseconds: number): string {
  try {
    return new Date(epochMilliseconds).toISOString();
  } catch (error) {
    throw new RangeError('RegistrySnapshot descriptor time is outside the ISO date range', { cause: error });
  }
}

/**
 * Compose a signer from the key selected when the snapshot attempt starts.
 * The signer deliberately has no keyring or environment dependency: callers
 * can retain this frozen key choice across retries and rotations.
 */
export function createEd25519RegistrySnapshotDescriptorSignerV1(
  selectedSigningKey: DymodSigningKey,
): RegistrySnapshotDescriptorSignerV1 {
  assertPrivateEd25519Key(selectedSigningKey.privateKey);
  const privateKey = selectedSigningKey.privateKey;
  const trustDomain = registryTrustDomainSchema.parse(selectedSigningKey.trustDomain);
  const keyId = registrySignatureSchemaV1.shape.keyId.parse(selectedSigningKey.keyId);

  return Object.freeze({
    trustDomain,
    keyId,
    sign(
      input: RegistrySnapshotDescriptorSigningInputV1,
    ): SignedRegistrySnapshotDescriptorV1 {
      const parsed = registrySnapshotDescriptorSigningInputSchemaV1.parse(input);
      if (parsed.trustDomain !== trustDomain) {
        throw new TypeError('RegistrySnapshot signing key trust domain does not match');
      }

      const createdAt = toCanonicalIsoDate(parsed.createdAtEpochMilliseconds);
      const expiresAt = toCanonicalIsoDate(
        parsed.createdAtEpochMilliseconds
          + REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
      );
      const unsignedPayload = {
        trustDomain,
        generation: parsed.generation,
        createdAt,
        expiresAt,
        contentBaseUrl: parsed.contentBaseUrl,
        indexPath: registryIndexPathnameV1(parsed.indexIdentity.sha256),
        indexSha256: parsed.indexIdentity.sha256,
        indexByteLength: parsed.indexIdentity.byteLength,
      } as const;
      const protectedBytes = createRegistrySnapshotPayloadSignatureBytesV1(
        unsignedPayload,
        keyId,
      ).bytes;
      const signature = registrySignatureSchemaV1.parse({
        algorithm: 'Ed25519',
        keyId,
        value: signEd25519(null, protectedBytes, privateKey).toString('base64url'),
      });
      const parsedDescriptor = decodeRegistrySnapshotDescriptorWire({
        schemaVersion: RegistrySnapshotDescriptorSchemaVersion,
        ...unsignedPayload,
        signature,
      });
      const descriptor = Object.freeze({
        ...parsedDescriptor,
        signature: Object.freeze(parsedDescriptor.signature),
      });
      const canonical = encodeRegistryCanonicalJson(
        registrySnapshotDescriptorWireSchemaV1,
        descriptor,
      );
      const stableCanonicalBytes = canonical.bytes;
      const identity = Object.freeze({
        canonicalJson: canonical.canonicalJson,
        get bytes() {
          return Uint8Array.from(stableCanonicalBytes);
        },
        byteLength: canonical.byteLength,
        sha256: createHash('sha256').update(stableCanonicalBytes).digest('hex'),
      });

      return Object.freeze({ descriptor, identity });
    },
  });
}

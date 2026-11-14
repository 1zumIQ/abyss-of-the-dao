import { verifyEd25519Signature } from '@daoyuan/crypto/ed25519';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import {
  RegistrySnapshotDescriptorSchemaVersion,
  createRegistrySnapshotProtectedMessageFromUnsignedPayloadV1,
  createRegistrySnapshotProtectedMessageV1,
  registrySnapshotDescriptorWireSchemaV1,
  registrySnapshotProtectedMessageSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';
import {
  decodeCurrentRegistryWire,
  encodeRegistryCanonicalJson,
  type RegistryCanonicalJson,
} from './snapshot-codec';

/**
 * Exact descriptor members protected by the RegistrySnapshot signature.
 * Keeping this as a strict public boundary lets publishers construct signing
 * bytes without inventing a placeholder signature first.
 */
export {
  registrySnapshotDescriptorWireSchemaV1,
} from '@daoyuan/domain/registry/authority';
export type {
  RegistrySnapshotDescriptorWireV1,
} from '@daoyuan/domain/registry/authority';

export type RegistrySnapshotDescriptor = RegistrySnapshotDescriptorWireV1;

export type RegistrySnapshotSignatureVerificationKey = Readonly<{
  trustDomain: RegistrySnapshotDescriptor['trustDomain'];
  keyId: string;
  rawPublicKey: Uint8Array;
}>;

export class RegistrySnapshotSignatureVerificationError extends Error {
  readonly code = 'REGISTRY_SNAPSHOT_SIGNATURE_INVALID' as const;

  constructor(options?: ErrorOptions) {
    super('RegistrySnapshot descriptor signature verification failed', options);
    this.name = 'RegistrySnapshotSignatureVerificationError';
  }
}

export class RegistrySnapshotFreshnessError extends RangeError {
  constructor(
    readonly code:
      | 'REGISTRY_SNAPSHOT_NOT_YET_VALID'
      | 'REGISTRY_SNAPSHOT_EXPIRED',
    options?: ErrorOptions,
  ) {
    super(
      code === 'REGISTRY_SNAPSHOT_EXPIRED'
        ? 'RegistrySnapshot descriptor has expired'
        : 'RegistrySnapshot descriptor is not valid yet',
      options,
    );
    this.name = 'RegistrySnapshotFreshnessError';
  }
}

export function decodeRegistrySnapshotDescriptorWire(
  input: unknown,
): RegistrySnapshotDescriptorWireV1 {
  return decodeCurrentRegistryWire(
    'snapshot-descriptor',
    RegistrySnapshotDescriptorSchemaVersion,
    registrySnapshotDescriptorWireSchemaV1,
    input,
  );
}

/**
 * V1 has no historical wire shape. Callers still enter through this explicit
 * migration boundary after verifying the original wire signature so a later
 * lineage cannot accidentally verify migrated bytes.
 */
export function migrateRegistrySnapshotDescriptorWireToCurrent(
  wire: RegistrySnapshotDescriptorWireV1,
): RegistrySnapshotDescriptor {
  return registrySnapshotDescriptorWireSchemaV1.parse(wire);
}

export function createRegistrySnapshotProtectedSignatureBytesV1(
  descriptorInput: unknown,
): RegistryCanonicalJson {
  return encodeRegistryCanonicalJson(
    registrySnapshotProtectedMessageSchemaV1,
    createRegistrySnapshotProtectedMessageV1(
      decodeRegistrySnapshotDescriptorWire(descriptorInput),
    ),
  );
}

/** Signing bytes for an unsigned descriptor payload, before any signature exists. */
export function createRegistrySnapshotPayloadSignatureBytesV1(
  payloadInput: unknown,
  keyIdInput: unknown,
): RegistryCanonicalJson {
  return encodeRegistryCanonicalJson(
    registrySnapshotProtectedMessageSchemaV1,
    createRegistrySnapshotProtectedMessageFromUnsignedPayloadV1(
      payloadInput,
      keyIdInput,
    ),
  );
}

/**
 * Low-level Ed25519 primitive for a caller-selected key. This function does
 * not load or prove membership in the Workshop build trust roots, evaluate
 * freshness, pin a generation, or verify any referenced content bytes.
 */
export async function verifyRegistrySnapshotDescriptorSignaturePrimitiveV1(
  descriptorInput: unknown,
  verificationKey: RegistrySnapshotSignatureVerificationKey,
): Promise<RegistrySnapshotDescriptorWireV1> {
  const descriptor = decodeRegistrySnapshotDescriptorWire(descriptorInput);
  if (
    descriptor.trustDomain !== verificationKey.trustDomain
    || descriptor.signature.keyId !== verificationKey.keyId
    || !(verificationKey.rawPublicKey instanceof Uint8Array)
    || verificationKey.rawPublicKey.byteLength !== 32
  ) {
    throw new RegistrySnapshotSignatureVerificationError();
  }

  const signature = decodeCanonicalBase64Url(descriptor.signature.value);
  if (signature?.byteLength !== 64) {
    throw new RegistrySnapshotSignatureVerificationError();
  }

  const valid = await verifyEd25519Signature({
    publicKeyBytes: verificationKey.rawPublicKey,
    signatureBytes: signature,
    protectedBytes: createRegistrySnapshotProtectedSignatureBytesV1(descriptor).bytes,
  });
  if (!valid) throw new RegistrySnapshotSignatureVerificationError();

  return descriptor;
}

/**
 * Pure time boundary. The caller supplies its observed clock so tests, SSR,
 * workers, and future snapshot-session composition share identical semantics.
 * `createdAt` is inclusive and `expiresAt` is exclusive.
 */
export function assertRegistrySnapshotDescriptorFreshAtV1(
  descriptorInput: unknown,
  observedAtEpochMilliseconds: number,
): RegistrySnapshotDescriptorWireV1 {
  if (!Number.isSafeInteger(observedAtEpochMilliseconds)) {
    throw new TypeError('RegistrySnapshot observed time must be a safe integer');
  }
  const descriptor = decodeRegistrySnapshotDescriptorWire(descriptorInput);
  if (observedAtEpochMilliseconds < Date.parse(descriptor.createdAt)) {
    throw new RegistrySnapshotFreshnessError('REGISTRY_SNAPSHOT_NOT_YET_VALID');
  }
  if (observedAtEpochMilliseconds >= Date.parse(descriptor.expiresAt)) {
    throw new RegistrySnapshotFreshnessError('REGISTRY_SNAPSHOT_EXPIRED');
  }
  return descriptor;
}

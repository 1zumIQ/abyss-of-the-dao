import {
  RegistrySnapshotDescriptorSchemaVersion,
  createRegistrySnapshotProtectedMessageFromUnsignedPayloadV1 as createSharedRegistrySnapshotProtectedMessageFromUnsignedPayloadV1,
  createRegistrySnapshotProtectedMessageV1 as createSharedRegistrySnapshotProtectedMessageV1,
  registrySnapshotDescriptorWireSchemaV1,
  registrySnapshotProtectedMessageSchemaV1,
  type RegistrySnapshotDescriptorWireV1,
  type RegistrySnapshotProtectedMessageV1,
} from '@daoyuan/catalog/embed/protocol/workshop-registry-authority';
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
  registrySnapshotDescriptorUnsignedPayloadSchemaV1,
  registrySnapshotDescriptorWireSchemaV1,
  registrySnapshotProtectedMessageSchemaV1,
} from '@daoyuan/catalog/embed/protocol/workshop-registry-authority';
export type {
  RegistrySnapshotDescriptorUnsignedPayloadV1,
  RegistrySnapshotDescriptorWireV1,
  RegistrySnapshotProtectedMessageV1,
} from '@daoyuan/catalog/embed/protocol/workshop-registry-authority';

export type RegistrySnapshotDescriptor = RegistrySnapshotDescriptorWireV1;

export type RegistrySnapshotSignatureVerificationKey = Readonly<{
  trustDomain: RegistrySnapshotDescriptor['trustDomain'];
  keyId: string;
  rawPublicKey: Uint8Array;
}>;

export class RegistrySnapshotSignatureVerificationError extends Error {
  readonly code = 'REGISTRY_SNAPSHOT_SIGNATURE_INVALID' as const;

  constructor() {
    super('RegistrySnapshot descriptor signature verification failed');
    this.name = 'RegistrySnapshotSignatureVerificationError';
  }
}

export class RegistrySnapshotFreshnessError extends RangeError {
  constructor(
    readonly code:
      | 'REGISTRY_SNAPSHOT_NOT_YET_VALID'
      | 'REGISTRY_SNAPSHOT_EXPIRED',
  ) {
    super(code === 'REGISTRY_SNAPSHOT_EXPIRED'
      ? 'RegistrySnapshot descriptor has expired'
      : 'RegistrySnapshot descriptor is not valid yet');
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

export function createRegistrySnapshotProtectedMessageV1(
  descriptorInput: unknown,
): RegistrySnapshotProtectedMessageV1 {
  const descriptor = decodeRegistrySnapshotDescriptorWire(descriptorInput);
  return createSharedRegistrySnapshotProtectedMessageV1(descriptor);
}

export function createRegistrySnapshotProtectedMessageFromUnsignedPayloadV1(
  payloadInput: unknown,
  keyIdInput: unknown,
): RegistrySnapshotProtectedMessageV1 {
  return createSharedRegistrySnapshotProtectedMessageFromUnsignedPayloadV1(
    payloadInput,
    keyIdInput,
  );
}

export function createRegistrySnapshotProtectedSignatureBytesV1(
  descriptorInput: unknown,
): RegistryCanonicalJson {
  return encodeRegistryCanonicalJson(
    registrySnapshotProtectedMessageSchemaV1,
    createRegistrySnapshotProtectedMessageV1(descriptorInput),
  );
}

export function createRegistrySnapshotProtectedSignatureBytesFromUnsignedPayloadV1(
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

function encodeBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

function decodeCanonicalBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/gu, '+').replace(/_/gu, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new RegistrySnapshotSignatureVerificationError();
  }
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (encodeBase64Url(bytes) !== value) {
    throw new RegistrySnapshotSignatureVerificationError();
  }
  return bytes;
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
  if (signature.byteLength !== 64) {
    throw new RegistrySnapshotSignatureVerificationError();
  }

  try {
    const publicKey = await globalThis.crypto.subtle.importKey(
      'raw',
      Uint8Array.from(verificationKey.rawPublicKey).buffer,
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const protectedBytes = createRegistrySnapshotProtectedSignatureBytesV1(descriptor).bytes;
    const valid = await globalThis.crypto.subtle.verify(
      { name: 'Ed25519' },
      publicKey,
      Uint8Array.from(signature).buffer,
      Uint8Array.from(protectedBytes).buffer,
    );
    if (!valid) throw new RegistrySnapshotSignatureVerificationError();
  } catch (error) {
    if (error instanceof RegistrySnapshotSignatureVerificationError) throw error;
    throw new RegistrySnapshotSignatureVerificationError();
  }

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

import { z } from 'zod';

import {
  REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT,
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  RegistrySnapshotDescriptorSchemaVersion,
  registryByteLengthSchema,
  registryContentBaseUrlSchema,
  registryGenerationSchema,
  registryIndexPathnameSchemaV1,
  registrySha256Schema,
  registrySignatureSchemaV1,
  registryTrustDomainSchema,
} from './snapshot-common';
import {
  createLosslessCanonicalWireSchema,
  decodeCurrentRegistryWire,
  encodeRegistryCanonicalJson,
  type RegistryCanonicalJson,
} from './snapshot-codec';

const registrySnapshotDescriptorUnsignedPayloadShapeV1 = {
  trustDomain: registryTrustDomainSchema,
  generation: registryGenerationSchema,
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  contentBaseUrl: registryContentBaseUrlSchema,
  indexPath: registryIndexPathnameSchemaV1,
  indexSha256: registrySha256Schema,
  indexByteLength: registryByteLengthSchema.max(REGISTRY_INDEX_MAX_CANONICAL_BYTES),
} as const;

function addRegistrySnapshotUnsignedPayloadIssuesV1(
  payload: Readonly<{
    createdAt: string;
    expiresAt: string;
    indexPath: string;
    indexSha256: string;
  }>,
  context: z.RefinementCtx,
): void {
  const createdAt = Date.parse(payload.createdAt);
  const expiresAt = Date.parse(payload.expiresAt);
  if (expiresAt - createdAt !== REGISTRY_SNAPSHOT_DESCRIPTOR_VALIDITY_MILLISECONDS) {
    context.addIssue({
      code: 'custom',
      path: ['expiresAt'],
      message: 'RegistrySnapshot descriptor validity must be exactly seven days',
    });
  }

  const expectedSuffix = `indexes/${payload.indexSha256}.json`;
  if (!payload.indexPath.endsWith(expectedSuffix)) {
    context.addIssue({
      code: 'custom',
      path: ['indexPath'],
      message: 'Registry Index pathname must be addressed by its SHA-256',
    });
  }
}

/**
 * Exact descriptor members protected by the RegistrySnapshot signature.
 * Keeping this as a strict public boundary lets publishers construct signing
 * bytes without inventing a placeholder signature first.
 */
export const registrySnapshotDescriptorUnsignedPayloadSchemaV1 = z.strictObject(
  registrySnapshotDescriptorUnsignedPayloadShapeV1,
).superRefine(addRegistrySnapshotUnsignedPayloadIssuesV1);

const registrySnapshotDescriptorObjectSchemaV1 = z.strictObject({
  schemaVersion: z.literal(RegistrySnapshotDescriptorSchemaVersion),
  ...registrySnapshotDescriptorUnsignedPayloadShapeV1,
  signature: registrySignatureSchemaV1,
}).superRefine(addRegistrySnapshotUnsignedPayloadIssuesV1);

export const registrySnapshotDescriptorWireSchemaV1 = createLosslessCanonicalWireSchema(
  registrySnapshotDescriptorObjectSchemaV1,
  { maxCanonicalByteLength: REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES },
);

const registrySnapshotProtectedMessageObjectSchemaV1 = z.strictObject({
  context: z.literal(REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT),
  schemaVersion: z.literal(RegistrySnapshotDescriptorSchemaVersion),
  algorithm: z.literal('Ed25519'),
  keyId: registrySignatureSchemaV1.shape.keyId,
  payload: registrySnapshotDescriptorUnsignedPayloadSchemaV1,
});

export const registrySnapshotProtectedMessageSchemaV1 = createLosslessCanonicalWireSchema(
  registrySnapshotProtectedMessageObjectSchemaV1,
);

export type RegistrySnapshotDescriptorWireV1 = z.infer<
  typeof registrySnapshotDescriptorWireSchemaV1
>;
export type RegistrySnapshotDescriptor = RegistrySnapshotDescriptorWireV1;
export type RegistrySnapshotDescriptorUnsignedPayloadV1 = z.infer<
  typeof registrySnapshotDescriptorUnsignedPayloadSchemaV1
>;
export type RegistrySnapshotProtectedMessageV1 = z.infer<
  typeof registrySnapshotProtectedMessageSchemaV1
>;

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
  return createRegistrySnapshotProtectedMessageFromUnsignedPayloadV1({
    trustDomain: descriptor.trustDomain,
    generation: descriptor.generation,
    createdAt: descriptor.createdAt,
    expiresAt: descriptor.expiresAt,
    contentBaseUrl: descriptor.contentBaseUrl,
    indexPath: descriptor.indexPath,
    indexSha256: descriptor.indexSha256,
    indexByteLength: descriptor.indexByteLength,
  }, descriptor.signature.keyId);
}

export function createRegistrySnapshotProtectedMessageFromUnsignedPayloadV1(
  payloadInput: unknown,
  keyIdInput: unknown,
): RegistrySnapshotProtectedMessageV1 {
  const payload = registrySnapshotDescriptorUnsignedPayloadSchemaV1.parse(payloadInput);
  return registrySnapshotProtectedMessageSchemaV1.parse({
    context: REGISTRY_SNAPSHOT_SIGNATURE_CONTEXT,
    schemaVersion: RegistrySnapshotDescriptorSchemaVersion,
    algorithm: 'Ed25519',
    keyId: registrySignatureSchemaV1.shape.keyId.parse(keyIdInput),
    payload,
  });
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

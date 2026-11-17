import 'server-only';

import {
  sign as signEd25519,
  verify as verifyEd25519,
  type KeyObject,
} from 'node:crypto';

import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  DYMOD_SIGNATURE_CONTEXT,
  dymodManifestWireSchema,
  dymodProtectedSignatureSchemaV1,
  dymodProtectedSignatureSchemaV2,
  dymodProtectedSignatureSchemaV3,
  dymodProtectedSignatureSchemaV4,
  withDymodCryptographicJsonPrecondition,
  type DymodManifestWire,
} from '@daoyuan/domain/dymod/manifest-wire';
import {
  DymodManifestSchemaVersion,
  dymodKeyIdSchema,
  dymodSignatureSchemaV1,
  manifestPayloadSchemaV1,
  type DymodManifestV1,
  type DymodManifestV2,
  type DymodManifestV3,
  type DymodManifestV4,
} from '@daoyuan/domain/mod-content/manifest';
import {
  workshopDymodManifestPayloadSchemaV2,
  workshopDymodManifestPayloadSchemaV3,
  workshopDymodManifestPayloadSchemaV4,
} from '@daoyuan/domain/dymod/contracts';

import type { DymodTrustDomain } from '@daoyuan/domain/dymod/key-registry';

/** Public keys a deployment trusts, materialized by its configured key binding. */
export type DymodTrustedPublicKeyRegistry = Readonly<{
  trustDomain: DymodTrustDomain;
  keyIds: readonly string[];
  getPublicKey(keyId: string): KeyObject | undefined;
}>;

export type DymodSigningKey = Readonly<{
  trustDomain: DymodTrustDomain;
  keyId: string;
  privateKey: KeyObject;
}>;

export type DymodActiveSigningKey = DymodSigningKey;

/** Private signing keys a deployment holds, materialized by its configured key binding. */
export type DymodSigningKeyring = Readonly<{
  trustDomain: DymodTrustDomain;
  activeKeyId: string;
  keyIds: readonly string[];
  getActiveSigningKey(): DymodSigningKey;
  getSigningKey(keyId: string): DymodSigningKey | undefined;
  requireSigningKey(keyId: string): DymodSigningKey;
}>;

export type WorkshopDymodSigningConfiguration = Readonly<{
  signingKeys: DymodSigningKeyring;
  trustedPublicKeys: DymodTrustedPublicKeyRegistry;
}>;

/** The configured key binding names the variable; publishers only classify the failure. */
export class WorkshopDymodKeyConfigurationError extends Error {
  readonly code = 'WORKSHOP_DYMOD_KEY_CONFIGURATION_INVALID';

  constructor(
    readonly trustDomain: DymodTrustDomain,
    readonly variableName: string,
    options?: ErrorOptions,
  ) {
    super(`Workshop ${trustDomain} .dymod key configuration is invalid`, options);
    this.name = 'WorkshopDymodKeyConfigurationError';
  }
}

export class DymodSigningKeyUnavailableError extends Error {
  readonly code = 'DYMOD_SIGNING_KEY_UNAVAILABLE';

  constructor(readonly keyId: string, options?: ErrorOptions) {
    super('Required .dymod private signing key is unavailable', options);
    this.name = 'DymodSigningKeyUnavailableError';
  }
}

const dymodManifestSigningInputSchemaV1 = withDymodCryptographicJsonPrecondition(
  z.strictObject({ schemaVersion: z.literal(1), payload: manifestPayloadSchemaV1 }),
);
const dymodManifestSigningInputSchemaV2 = withDymodCryptographicJsonPrecondition(
  z.strictObject({ schemaVersion: z.literal(2), payload: workshopDymodManifestPayloadSchemaV2 }),
);
const dymodManifestSigningInputSchemaV3 = withDymodCryptographicJsonPrecondition(
  z.strictObject({ schemaVersion: z.literal(3), payload: workshopDymodManifestPayloadSchemaV3 }),
);
const dymodManifestSigningInputSchemaV4 = withDymodCryptographicJsonPrecondition(
  z.strictObject({
    schemaVersion: z.literal(DymodManifestSchemaVersion),
    payload: workshopDymodManifestPayloadSchemaV4,
  }),
);

/** Historical inputs remain signable only to replay frozen sealed publications. */
const dymodManifestSigningInputSchema = z.union([
  dymodManifestSigningInputSchemaV1,
  dymodManifestSigningInputSchemaV2,
  dymodManifestSigningInputSchemaV3,
  dymodManifestSigningInputSchemaV4,
]);
type DymodManifestSigningInput = z.infer<typeof dymodManifestSigningInputSchema>;

export type DymodManifestSigningInputV2 = z.infer<
  typeof dymodManifestSigningInputSchemaV2
>;
export type DymodManifestSigningInputV3 = z.infer<
  typeof dymodManifestSigningInputSchemaV3
>;
export type DymodManifestSigningInputV4 = z.infer<
  typeof dymodManifestSigningInputSchemaV4
>;

export type DymodManifestSigner = Readonly<{
  keyId: string;
  sign(input: DymodManifestSigningInput): DymodManifestWire | Promise<DymodManifestWire>;
}>;

type DymodSynchronousManifestSigner = Readonly<{
  keyId: string;
  sign(input: DymodManifestSigningInputV4): DymodManifestV4;
  sign(input: DymodManifestSigningInputV3): DymodManifestV3;
  sign(input: DymodManifestSigningInputV2): DymodManifestV2;
  sign(input: DymodManifestSigningInputV1): DymodManifestV1;
  sign(input: DymodManifestSigningInput): DymodManifestWire;
}>;

export type DymodManifestVerifier = Readonly<{
  verify(manifest: DymodManifestWire): void;
}>;

export class DymodSignatureVerificationError extends Error {
  readonly code = 'DYMOD_SIGNATURE_INVALID';

  constructor(options?: ErrorOptions) {
    super('.dymod signature verification failed', options);
    this.name = 'DymodSignatureVerificationError';
  }
}

class DymodUnknownSigningKeyError extends Error {
  readonly code = 'DYMOD_SIGNING_KEY_UNKNOWN';

  constructor(readonly keyId: string, options?: ErrorOptions) {
    super('.dymod signing key is not trusted', options);
    this.name = 'DymodUnknownSigningKeyError';
  }
}

function assertKeyType(key: KeyObject, expectedType: 'private' | 'public'): void {
  if (key.type !== expectedType || key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError(`Expected an Ed25519 ${expectedType} key`);
  }
}

function parseLosslessCryptographicJson<Output>(
  schema: z.ZodType<Output>,
  input: unknown,
): Output {
  const rawCanonicalJson = requireCanonicalJson(input);
  const parsed = schema.parse(input);
  if (requireCanonicalJson(parsed) !== rawCanonicalJson) {
    throw new TypeError('Cryptographic JSON parsing must preserve every input member');
  }
  return parsed;
}

export function createDymodProtectedSignatureBytesV1(
  input: Pick<DymodManifestWire, 'schemaVersion' | 'payload'>,
  keyId: string,
): Uint8Array {
  const parsedInput = parseLosslessCryptographicJson(
    dymodManifestSigningInputSchema,
    input,
  );
  const protectedSignature = parseLosslessCryptographicJson(
    z.union([
      dymodProtectedSignatureSchemaV1,
      dymodProtectedSignatureSchemaV2,
      dymodProtectedSignatureSchemaV3,
      dymodProtectedSignatureSchemaV4,
    ]),
    {
      context: DYMOD_SIGNATURE_CONTEXT,
      schemaVersion: parsedInput.schemaVersion,
      algorithm: 'Ed25519',
      keyId: dymodKeyIdSchema.parse(keyId),
      payload: parsedInput.payload,
    },
  );
  return Buffer.from(requireCanonicalJson(protectedSignature), 'utf8');
}

export function createEd25519DymodManifestSigner(
  activeSigningKey: DymodActiveSigningKey,
): DymodSynchronousManifestSigner {
  const privateKey = activeSigningKey.privateKey;
  assertKeyType(privateKey, 'private');
  const keyId = dymodKeyIdSchema.parse(activeSigningKey.keyId);
  function sign(input: DymodManifestSigningInputV4): DymodManifestV4;
  function sign(input: DymodManifestSigningInputV3): DymodManifestV3;
  function sign(input: DymodManifestSigningInputV2): DymodManifestV2;
  function sign(input: DymodManifestSigningInputV1): DymodManifestV1;
  function sign(input: DymodManifestSigningInput): DymodManifestWire;
  function sign(input: DymodManifestSigningInput): DymodManifestWire {
      const parsedInput = parseLosslessCryptographicJson(
        dymodManifestSigningInputSchema,
        input,
      );
      const protectedBytes = createDymodProtectedSignatureBytesV1(parsedInput, keyId);
      const signature = dymodSignatureSchemaV1.parse({
        algorithm: 'Ed25519',
        keyId,
        value: signEd25519(null, protectedBytes, privateKey)
          .toString('base64url'),
      });
      return parseLosslessCryptographicJson(
        dymodManifestWireSchema,
        { ...parsedInput, signature },
      );
  }
  return Object.freeze({ keyId, sign });
}

export function createEd25519DymodManifestVerifier(
  trustedPublicKeys: DymodTrustedPublicKeyRegistry,
): DymodManifestVerifier {
  const trustedKeys = new Map(trustedPublicKeys.keyIds.map((keyId) => {
    const publicKey = trustedPublicKeys.getPublicKey(keyId);
    if (!publicKey) throw new TypeError('Trusted Ed25519 public key is unavailable');
    assertKeyType(publicKey, 'public');
    return [keyId, publicKey] as const;
  }));
  return Object.freeze({
    verify(manifest: DymodManifestWire): void {
      const parsed = parseLosslessCryptographicJson(dymodManifestWireSchema, manifest);
      const publicKey = trustedKeys.get(parsed.signature.keyId);
      if (!publicKey) throw new DymodUnknownSigningKeyError(parsed.signature.keyId);

      const signature = decodeCanonicalBase64Url(parsed.signature.value);
      if (signature?.byteLength !== 64) {
        throw new DymodSignatureVerificationError();
      }
      const protectedBytes = createDymodProtectedSignatureBytesV1(
        { schemaVersion: parsed.schemaVersion, payload: parsed.payload },
        parsed.signature.keyId,
      );
      if (!verifyEd25519(null, protectedBytes, publicKey, signature)) {
        throw new DymodSignatureVerificationError();
      }
    },
  });
}

type DymodManifestSigningInputV1 = Pick<Extract<DymodManifestWire, { schemaVersion: 1 }>, 'schemaVersion' | 'payload'>;

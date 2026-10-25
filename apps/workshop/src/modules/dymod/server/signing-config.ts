import 'server-only';

import {
  createPrivateKey,
  createPublicKey,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  dymodSignatureAlgorithmSchema,
  withDymodCryptographicJsonPrecondition,
} from '@daoyuan/domain/dymod/manifest-wire';
import {
  dymodRawPublicKeyValueSchema,
  dymodTrustDomainSchema,
  type DymodPublicKeyRegistryDataV1,
  type DymodTrustDomain,
} from '@daoyuan/domain/dymod/key-registry';

import {
  resolveDymodTrustDomain,
  WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES,
  WorkshopDymodKeyConfigurationError,
} from './key-environment';
import { readDymodPublicKeyRegistry } from './public-key-registry';

export {
  WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES,
  WorkshopDymodKeyConfigurationError,
} from './key-environment';

const DymodSigningKeyringConfigSchemaVersion = 1 as const;
export const DYMOD_MAX_RETAINED_PRIVATE_KEYS = 7;

export const dymodRawPrivateKeySeedSchema = z.string().regex(
  /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/,
  'Expected a canonical unpadded Base64URL 32-byte Ed25519 private key seed',
);

const dymodSerializedPrivateKeySchemaV1 = z.strictObject({
  keyId: dymodKeyIdSchema,
  algorithm: dymodSignatureAlgorithmSchema,
  format: z.literal('raw-seed'),
  encoding: z.literal('base64url'),
  value: dymodRawPrivateKeySeedSchema,
});

export const dymodSigningKeyringConfigDataSchemaV1 = withDymodCryptographicJsonPrecondition(
  z.object({
    trustDomain: dymodTrustDomainSchema,
    active: dymodSerializedPrivateKeySchemaV1,
    retained: z.array(dymodSerializedPrivateKeySchemaV1)
      .max(DYMOD_MAX_RETAINED_PRIVATE_KEYS),
  }).superRefine(({ active, retained }, context) => {
    const keys = [active, ...retained];
    if (new Set(keys.map(({ keyId }) => keyId)).size !== keys.length) {
      context.addIssue({
        code: 'custom',
        path: ['retained'],
        message: 'Private signing key IDs must be unique',
      });
    }
    if (new Set(keys.map(({ value }) => value)).size !== keys.length) {
      context.addIssue({
        code: 'custom',
        path: ['retained'],
        message: 'Private signing key material must be unique',
      });
    }
  }),
);

const dymodSigningKeyringConfigSchemaV1 = withDymodCryptographicJsonPrecondition(
  createEnvelopeSchema(
    DymodSigningKeyringConfigSchemaVersion,
    dymodSigningKeyringConfigDataSchemaV1,
  ),
);

export const dymodSigningKeyringConfigCodec = createVersionedEnvelopeCodec({
  schemaVersion: DymodSigningKeyringConfigSchemaVersion,
  dataSchema: dymodSigningKeyringConfigDataSchemaV1,
  persistedSchema: dymodSigningKeyringConfigSchemaV1,
  migrate: (persisted) => persisted.data,
});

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

export class DymodSigningKeyUnavailableError extends Error {
  readonly code = 'DYMOD_SIGNING_KEY_UNAVAILABLE';

  constructor(readonly keyId: string, options?: ErrorOptions) {
    super('Required .dymod private signing key is unavailable', options);
    this.name = 'DymodSigningKeyUnavailableError';
  }
}

function createEd25519PublicKey(rawPublicKey: string): KeyObject {
  const jwk: JsonWebKey = {
    kty: 'OKP',
    crv: 'Ed25519',
    x: rawPublicKey,
  };
  const publicKey = createPublicKey({ key: jwk, format: 'jwk' });
  if (publicKey.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('Expected an Ed25519 public key');
  }
  return publicKey;
}

function materializeTrustedPublicKeys(
  config: DymodPublicKeyRegistryDataV1,
): DymodTrustedPublicKeyRegistry {
  const keys = new Map<string, KeyObject>();
  for (const [keyId, serialized] of Object.entries(config.keys)) {
    keys.set(keyId, createEd25519PublicKey(serialized.value));
  }
  const keyIds = Object.freeze([...keys.keys()].sort());
  return Object.freeze({
    trustDomain: config.trustDomain,
    keyIds,
    getPublicKey(keyId: string): KeyObject | undefined {
      return keys.get(keyId);
    },
  });
}

export function readDymodTrustedPublicKeyRegistry(
  environment: Readonly<Record<string, string | undefined>>,
): DymodTrustedPublicKeyRegistry {
  const registry = readDymodPublicKeyRegistry(environment);
  const trustDomain = registry.data.trustDomain;
  const variableName = WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.trustedPublicKeyRegistry;

  try {
    return materializeTrustedPublicKeys(registry.data);
  } catch {
    throw new WorkshopDymodKeyConfigurationError(trustDomain, variableName);
  }
}

function createEd25519PrivateKey(
  privateSeed: string,
  rawPublicKey: string,
): KeyObject {
  const jwk: JsonWebKey = {
    kty: 'OKP',
    crv: 'Ed25519',
    x: rawPublicKey,
    d: privateSeed,
  };
  const privateKey = createPrivateKey({ key: jwk, format: 'jwk' });
  if (privateKey.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('Expected an Ed25519 private key');
  }

  const derivedPublicJwk = createPublicKey(privateKey).export({ format: 'jwk' });
  if (
    derivedPublicJwk.kty !== 'OKP'
    || derivedPublicJwk.crv !== 'Ed25519'
    || dymodRawPublicKeyValueSchema.safeParse(derivedPublicJwk.x).data !== rawPublicKey
  ) {
    throw new TypeError('Ed25519 private key does not match its trusted public key');
  }
  return privateKey;
}

function materializeSigningKey(
  serialized: z.infer<typeof dymodSerializedPrivateKeySchemaV1>,
  trustDomain: DymodTrustDomain,
  trustedPublicKeys: DymodTrustedPublicKeyRegistry,
): DymodSigningKey {
  const publicKey = trustedPublicKeys.getPublicKey(serialized.keyId);
  if (!publicKey) throw new TypeError('Private signing key is not registered');
  const publicJwk = publicKey.export({ format: 'jwk' });
  const rawPublicKey = dymodRawPublicKeyValueSchema.safeParse(publicJwk.x);
  if (!rawPublicKey.success) throw new TypeError('Trusted public key is invalid');

  return Object.freeze({
    trustDomain,
    keyId: serialized.keyId,
    privateKey: createEd25519PrivateKey(serialized.value, rawPublicKey.data),
  });
}

export function readDymodSigningKeyring(
  environment: Readonly<Record<string, string | undefined>>,
  trustedPublicKeys: DymodTrustedPublicKeyRegistry,
): DymodSigningKeyring {
  const trustDomain = resolveDymodTrustDomain(environment);
  const variableName = WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES.signingKeyring;
  const raw = environment[variableName];
  const decoded = typeof raw === 'string'
    ? dymodSigningKeyringConfigCodec.safeDecodeJson(raw)
    : null;
  if (
    !decoded?.success
    || decoded.data.data.trustDomain !== trustDomain
    || trustedPublicKeys.trustDomain !== trustDomain
  ) {
    throw new WorkshopDymodKeyConfigurationError(trustDomain, variableName);
  }

  try {
    const serialized = decoded.data.data;
    const materialized = [serialized.active, ...serialized.retained].map((key) => (
      materializeSigningKey(key, trustDomain, trustedPublicKeys)
    ));
    const signingKeys = new Map(materialized.map((key) => [key.keyId, key]));
    const activeSigningKey = signingKeys.get(serialized.active.keyId);
    if (!activeSigningKey) throw new TypeError('Active signing key is unavailable');

    return Object.freeze({
      trustDomain,
      activeKeyId: activeSigningKey.keyId,
      keyIds: Object.freeze(materialized.map(({ keyId }) => keyId)),
      getActiveSigningKey(): DymodSigningKey {
        return activeSigningKey;
      },
      getSigningKey(keyId: string): DymodSigningKey | undefined {
        return signingKeys.get(keyId);
      },
      requireSigningKey(keyId: string): DymodSigningKey {
        const signingKey = signingKeys.get(keyId);
        if (!signingKey) throw new DymodSigningKeyUnavailableError(keyId);
        return signingKey;
      },
    });
  } catch {
    throw new WorkshopDymodKeyConfigurationError(trustDomain, variableName);
  }
}

/** Resolve signing material only inside an explicitly composed publication runtime. */
export function readWorkshopDymodSigningConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopDymodSigningConfiguration {
  const trustedPublicKeys = readDymodTrustedPublicKeyRegistry(environment);
  return Object.freeze({
    trustedPublicKeys,
    signingKeys: readDymodSigningKeyring(environment, trustedPublicKeys),
  });
}

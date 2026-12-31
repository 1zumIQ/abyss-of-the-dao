import 'server-only';

import {
  createPrivateKey,
  createPublicKey,
  type JsonWebKey,
  type KeyObject,
} from 'node:crypto';

import { dymodTrustDomainSchema, dymodRawPublicKeyValueSchema } from '@daoyuan/domain/dymod/contracts';
import { canonicalBase64UrlBytesSchema } from '@daoyuan/schema/base64';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { withDymodCryptographicJsonPrecondition } from '@daoyuan/domain/dymod/manifest-wire';
import {
  dymodKeyIdSchema,
  dymodSignatureAlgorithmSchema,
} from '@daoyuan/domain/mod-content/manifest';
import type { DymodPublicKeyRegistryDataV1, DymodTrustDomain } from '@daoyuan/domain/dymod/key-registry';

import {
  resolveDymodTrustDomain,
  WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES,
} from './key-environment';
import { readDymodPublicKeyRegistry } from './public-key-registry';
import {
  DymodSigningKeyUnavailableError,
  WorkshopDymodKeyConfigurationError,
  type DymodSigningKey,
  type DymodSigningKeyring,
  type DymodTrustedPublicKeyRegistry,
  type WorkshopDymodSigningConfiguration,
} from '@daoyuan/domain/dymod/signing';

export { WORKSHOP_DYMOD_KEY_ENVIRONMENT_VARIABLES } from './key-environment';

const DymodSigningKeyringConfigSchemaVersion = 1 as const;
export const DYMOD_MAX_RETAINED_PRIVATE_KEYS = 7;

export const dymodRawPrivateKeySeedSchema = canonicalBase64UrlBytesSchema(
  32,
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
});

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
  } catch (error) {
    throw new WorkshopDymodKeyConfigurationError(trustDomain, variableName, { cause: error });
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
    // eslint-disable-next-line daoyuan-errors/caught-error-cause -- Node's key-import errors can quote the private signing key they reject.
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

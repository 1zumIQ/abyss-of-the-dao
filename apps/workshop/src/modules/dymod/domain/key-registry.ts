import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  dymodKeyIdSchema,
  dymodSignatureAlgorithmSchema,
  withDymodCryptographicJsonPrecondition,
} from './contracts';

export const DymodPublicKeyRegistrySchemaVersion = 1 as const;
export const DYMOD_MAX_TRUSTED_PUBLIC_KEYS = 32;

export const dymodTrustDomainSchema = z.enum(['production', 'preview']);

export const dymodRawPublicKeyValueSchema = z.string().regex(
  /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/,
  'Expected a canonical unpadded Base64URL 32-byte Ed25519 public key',
);

export const dymodTrustedPublicKeySchemaV1 = z.strictObject({
  algorithm: dymodSignatureAlgorithmSchema,
  format: z.literal('raw'),
  encoding: z.literal('base64url'),
  value: dymodRawPublicKeyValueSchema,
});

export const dymodPublicKeyRegistryDataSchemaV1 = withDymodCryptographicJsonPrecondition(
  z.strictObject({
    trustDomain: dymodTrustDomainSchema,
    keys: z.record(dymodKeyIdSchema, dymodTrustedPublicKeySchemaV1).refine(
      (keys) => Object.keys(keys).length > 0,
      'At least one trusted public key is required',
    ).refine(
      (keys) => Object.keys(keys).length <= DYMOD_MAX_TRUSTED_PUBLIC_KEYS,
      `At most ${DYMOD_MAX_TRUSTED_PUBLIC_KEYS} trusted public keys are allowed`,
    ),
  }).superRefine(({ keys }, context) => {
    const keyIdByMaterial = new Map<string, string>();
    for (const [keyId, key] of Object.entries(keys)) {
      const previousKeyId = keyIdByMaterial.get(key.value);
      if (previousKeyId !== undefined) {
        context.addIssue({
          code: 'custom',
          path: ['keys', keyId, 'value'],
          message: `Public key material is already registered as ${previousKeyId}`,
        });
        continue;
      }
      keyIdByMaterial.set(key.value, keyId);
    }
  }),
);

export const dymodPublicKeyRegistrySchemaV1 = withDymodCryptographicJsonPrecondition(
  createEnvelopeSchema(
    DymodPublicKeyRegistrySchemaVersion,
    dymodPublicKeyRegistryDataSchemaV1,
  ).strict(),
);

export const dymodPublicKeyRegistryCodec = createVersionedEnvelopeCodec({
  schemaVersion: DymodPublicKeyRegistrySchemaVersion,
  dataSchema: dymodPublicKeyRegistryDataSchemaV1,
  persistedSchema: dymodPublicKeyRegistrySchemaV1,
  migrate: (persisted) => persisted.data,
});

export type DymodTrustDomain = z.infer<typeof dymodTrustDomainSchema>;
export type DymodTrustedPublicKeyV1 = z.infer<typeof dymodTrustedPublicKeySchemaV1>;
export type DymodPublicKeyRegistryDataV1 = z.infer<
  typeof dymodPublicKeyRegistryDataSchemaV1
>;

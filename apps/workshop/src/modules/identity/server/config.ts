import 'server-only';

import { createSecretKey, type KeyObject } from 'node:crypto';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_IDENTITY_KEY_CONFIG_SCHEMA_VERSION = 1 as const;

export const WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES = Object.freeze({
  discordSubjectKeyring: 'DAOYUAN_WORKSHOP_DISCORD_SUBJECT_HMAC_KEYRING',
  publisherKey: 'DAOYUAN_WORKSHOP_PUBLISHER_HMAC_KEY',
} as const);

export type WorkshopIdentityKeyEnvironmentVariable =
  typeof WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES[keyof typeof WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES];

export type WorkshopIdentityHmacKey = Readonly<{
  keyVersion: number;
  secretKey: KeyObject;
}>;

export type WorkshopIdentityKeyConfig = Readonly<{
  discordSubjectLookup: Readonly<{
    active: WorkshopIdentityHmacKey;
    /**
     * Non-active lookup candidates. These normally retain old keys, but may briefly
     * include a staged next key during a safe two-phase rotation.
     */
    retained: readonly WorkshopIdentityHmacKey[];
  }>;
  publisher: WorkshopIdentityHmacKey;
}>;

export type WorkshopIdentityKeyConfigSchemaResult = Readonly<{
  config: WorkshopIdentityKeyConfig | null;
  invalidVariables: readonly WorkshopIdentityKeyEnvironmentVariable[];
}>;

const workshopIdentityKeyConfigurationErrorIdentities = new WeakSet<object>();

export class WorkshopIdentityKeyConfigurationError extends Error {
  readonly code = 'WORKSHOP_IDENTITY_KEY_CONFIGURATION_INVALID';

  constructor(readonly invalidVariables: readonly WorkshopIdentityKeyEnvironmentVariable[]) {
    super('Workshop identity key configuration is unavailable');
    this.name = 'WorkshopIdentityKeyConfigurationError';
    workshopIdentityKeyConfigurationErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopIdentityKeyConfigurationError(
  error: unknown,
): error is WorkshopIdentityKeyConfigurationError {
  return typeof error === 'object'
    && error !== null
    && workshopIdentityKeyConfigurationErrorIdentities.has(error);
}

const keyVersionSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

const canonicalSecretSchema = z.string().superRefine((value, context) => {
  if (
    value.trim() !== value
    || value.length % 4 !== 0
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)
  ) {
    context.addIssue({ code: 'custom', message: 'Expected canonical Base64' });
    return;
  }

  const decoded = Buffer.from(value, 'base64');
  if (decoded.byteLength !== 32 || decoded.toString('base64') !== value) {
    context.addIssue({ code: 'custom', message: 'Expected a canonical 32-byte secret' });
  }
});

const serializedHmacKeyShape = {
  keyVersion: keyVersionSchema,
  key: canonicalSecretSchema,
} as const;

const serializedHmacKeySchema = z.strictObject(serializedHmacKeyShape);
const publisherKeyDataSchema = z.object(serializedHmacKeyShape);

const discordSubjectKeyringDataSchema = z.object({
  active: serializedHmacKeySchema,
  retained: z.array(serializedHmacKeySchema),
}).superRefine((keyring, context) => {
  const keys = [keyring.active, ...keyring.retained];
  const versions = keys.map((key) => key.keyVersion);
  if (new Set(versions).size !== versions.length) {
    context.addIssue({
      code: 'custom',
      path: ['retained'],
      message: 'HMAC key versions must be unique',
    });
  }
  if (new Set(keys.map((key) => key.key)).size !== keys.length) {
    context.addIssue({
      code: 'custom',
      path: ['retained'],
      message: 'HMAC key material must be unique',
    });
  }
  keyring.retained.forEach((key, index) => {
    const previous = keyring.retained[index - 1];
    if (previous && previous.keyVersion <= key.keyVersion) {
      context.addIssue({
        code: 'custom',
        path: ['retained', index, 'keyVersion'],
        message: 'Retained HMAC key versions must be strictly descending',
      });
    }
  });
});

const discordSubjectKeyringEnvelopeSchema = createEnvelopeSchema(
  WORKSHOP_IDENTITY_KEY_CONFIG_SCHEMA_VERSION,
  discordSubjectKeyringDataSchema,
);

const publisherKeyEnvelopeSchema = createEnvelopeSchema(
  WORKSHOP_IDENTITY_KEY_CONFIG_SCHEMA_VERSION,
  publisherKeyDataSchema,
);

const discordSubjectKeyringCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_IDENTITY_KEY_CONFIG_SCHEMA_VERSION,
  dataSchema: discordSubjectKeyringDataSchema,
  persistedSchema: discordSubjectKeyringEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

const publisherKeyCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_IDENTITY_KEY_CONFIG_SCHEMA_VERSION,
  dataSchema: publisherKeyDataSchema,
  persistedSchema: publisherKeyEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

function materializeKey(serialized: z.infer<typeof serializedHmacKeySchema>): WorkshopIdentityHmacKey {
  return Object.freeze({
    keyVersion: serialized.keyVersion,
    secretKey: createSecretKey(Buffer.from(serialized.key, 'base64')),
  });
}

export function parseWorkshopIdentityKeyConfigSchema(
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopIdentityKeyConfigSchemaResult {
  const invalidVariables: WorkshopIdentityKeyEnvironmentVariable[] = [];
  const keyringVariable = WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.discordSubjectKeyring;
  const publisherVariable = WORKSHOP_IDENTITY_KEY_ENVIRONMENT_VARIABLES.publisherKey;
  const keyring = typeof environment[keyringVariable] === 'string'
    ? discordSubjectKeyringCodec.safeDecodeJson(environment[keyringVariable])
    : null;
  const publisher = typeof environment[publisherVariable] === 'string'
    ? publisherKeyCodec.safeDecodeJson(environment[publisherVariable])
    : null;

  if (!keyring?.success) invalidVariables.push(keyringVariable);
  if (!publisher?.success) invalidVariables.push(publisherVariable);
  if (!keyring?.success || !publisher?.success) {
    return Object.freeze({ config: null, invalidVariables: Object.freeze(invalidVariables) });
  }

  const lookupKeyMaterial = [
    keyring.data.data.active.key,
    ...keyring.data.data.retained.map((key) => key.key),
  ];
  if (lookupKeyMaterial.includes(publisher.data.data.key)) {
    invalidVariables.push(keyringVariable, publisherVariable);
    return Object.freeze({ config: null, invalidVariables: Object.freeze(invalidVariables) });
  }

  return Object.freeze({
    config: Object.freeze({
      discordSubjectLookup: Object.freeze({
        active: materializeKey(keyring.data.data.active),
        retained: Object.freeze(keyring.data.data.retained.map(materializeKey)),
      }),
      publisher: materializeKey(publisher.data.data),
    }),
    invalidVariables: Object.freeze(invalidVariables),
  });
}

export function readWorkshopIdentityKeyConfig(
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopIdentityKeyConfig {
  const parsed = parseWorkshopIdentityKeyConfigSchema(environment);
  if (!parsed.config) {
    throw new WorkshopIdentityKeyConfigurationError(parsed.invalidVariables);
  }
  return parsed.config;
}

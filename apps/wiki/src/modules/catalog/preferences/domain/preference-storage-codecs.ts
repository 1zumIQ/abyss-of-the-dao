import {
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
  type VersionedEnvelopeStorageCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { normalizePortraitVariant, type PortraitVariant } from '@daoyuan/catalog/character/domain';
import { normalizeVersionKey, type VersionKey } from '@daoyuan/catalog/versioning';
import { sanitizeFavoriteList } from './preferences';

export const PREFERENCE_STORAGE_SCHEMA_VERSION = 1 as const;
export const PORTRAIT_PREFERENCE_STORAGE_SCHEMA_VERSION = 2 as const;

function legacySchema<Data>(normalize: (value: unknown) => Data | undefined) {
  return createUnversionedLegacySchema(z.unknown())
    .transform((value, context) => {
      const data = normalize(value);
      if (data === undefined) {
        context.addIssue({ code: 'custom', message: 'Invalid legacy preference value' });
        return z.NEVER;
      }
      return { schemaVersion: 0 as const, data };
    });
}

const favoriteListSchema = z.array(z.string());
const versionSchema = z.custom<VersionKey>((value) => normalizeVersionKey(value) === value);
const portraitV1Schema = z.enum(['male', 'female']);
const portraitSchema = z.enum(['male', 'female', 'special']);

export const favoriteListStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: PREFERENCE_STORAGE_SCHEMA_VERSION,
  dataSchema: favoriteListSchema,
  persistedSchema: z.union([
    legacySchema((value) => sanitizeFavoriteList(value)),
    createEnvelopeSchema(PREFERENCE_STORAGE_SCHEMA_VERSION, favoriteListSchema),
  ]),
  migrate: (persisted) => persisted.data,
});

export const versionStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: PREFERENCE_STORAGE_SCHEMA_VERSION,
  dataSchema: versionSchema,
  persistedSchema: z.union([
    legacySchema((value) => normalizeVersionKey(value)),
    createEnvelopeSchema(PREFERENCE_STORAGE_SCHEMA_VERSION, versionSchema),
  ]),
  migrate: (persisted) => persisted.data,
});

export const portraitStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: PORTRAIT_PREFERENCE_STORAGE_SCHEMA_VERSION,
  dataSchema: portraitSchema,
  persistedSchema: z.union([
    legacySchema((value) => normalizePortraitVariant(value)),
    createEnvelopeSchema(PREFERENCE_STORAGE_SCHEMA_VERSION, portraitV1Schema),
    createEnvelopeSchema(PORTRAIT_PREFERENCE_STORAGE_SCHEMA_VERSION, portraitSchema),
  ]),
  migrate: (persisted) => persisted.data,
});

export type PreferenceStorageCodec<Data> = VersionedEnvelopeStorageCodec<Data>;

export function encodeFavoriteListPreference(value: string[]): string {
  return favoriteListStorageCodec.encodeJson(value);
}

export function encodeVersionPreference(value: VersionKey): string {
  return versionStorageCodec.encodeJson(value);
}

export type StoredPortraitPreference = PortraitVariant;

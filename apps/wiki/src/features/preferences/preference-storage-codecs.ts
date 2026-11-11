import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
  type VersionedEnvelopeStorageCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import { normalizeVersionKey } from '@daoyuan/content/versioning/normalization';
import type { VersionKey } from '@daoyuan/content/versioning/policy';
import { wikiEntryIdSchema, type WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { favoriteIdsFromNames } from './favorite-names';
import {
  portraitPreferencesFromVariant,
  portraitPreferencesForVariant,
  sanitizeFavoriteList,
} from "./preferences";

const FAVORITE_LIST_STORAGE_SCHEMA_VERSION = 2 as const;
const VERSION_PREFERENCE_STORAGE_SCHEMA_VERSION = 1 as const;
const PORTRAIT_PREFERENCE_STORAGE_SCHEMA_VERSION = 3 as const;
const IMAGE_PREFERENCE_STORAGE_SCHEMA_VERSION = 1 as const;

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

// Frozen: legacy arrays and v1 Envelopes hold character names.
const favoriteNameListV1Schema = z.array(z.string());
const favoriteListSchema = z.array(wikiEntryIdSchema).transform((ids) => [...new Set(ids)]);
const versionSchema = z.custom<VersionKey>((value) => normalizeVersionKey(value) === value);
const portraitV1Schema = z.enum(['male', 'female']);
const portraitV2Schema = z.enum(['male', 'female', 'special']);
const portraitSchema = z.object({
  female: z.boolean(),
  special: z.boolean(),
});
const imagePreferencesSchema = z.object({
  nai: z.boolean(),
  real: z.boolean(),
});

export const favoriteListStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: FAVORITE_LIST_STORAGE_SCHEMA_VERSION,
  dataSchema: favoriteListSchema,
  persistedSchema: z.union([
    legacySchema((value) => sanitizeFavoriteList(value)),
    createEnvelopeSchema(1, favoriteNameListV1Schema),
    createEnvelopeSchema(FAVORITE_LIST_STORAGE_SCHEMA_VERSION, favoriteListSchema),
  ]),
  migrate: (persisted) => (
    persisted.schemaVersion === FAVORITE_LIST_STORAGE_SCHEMA_VERSION
      ? persisted.data
      : favoriteIdsFromNames(persisted.data)
  ),
});

export const versionStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: VERSION_PREFERENCE_STORAGE_SCHEMA_VERSION,
  dataSchema: versionSchema,
  persistedSchema: z.union([
    legacySchema((value) => normalizeVersionKey(value)),
    createEnvelopeSchema(VERSION_PREFERENCE_STORAGE_SCHEMA_VERSION, versionSchema),
  ]),
  migrate: (persisted) => persisted.data,
});

export const portraitStorageCodec = createVersionedEnvelopeCodec({
  schemaVersion: PORTRAIT_PREFERENCE_STORAGE_SCHEMA_VERSION,
  dataSchema: portraitSchema,
  persistedSchema: z.union([
    legacySchema((value) => portraitPreferencesFromVariant(value)),
    createEnvelopeSchema(1, portraitV1Schema),
    createEnvelopeSchema(2, portraitV2Schema),
    createEnvelopeSchema(PORTRAIT_PREFERENCE_STORAGE_SCHEMA_VERSION, portraitSchema),
  ]),
  migrate: (persisted) => (
    typeof persisted.data === 'string'
      ? portraitPreferencesForVariant(persisted.data)
      : persisted.data
  ),
});

export const imagePreferencesStorageCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: IMAGE_PREFERENCE_STORAGE_SCHEMA_VERSION,
  dataSchema: imagePreferencesSchema,
});

export type PreferenceStorageCodec<Data> = VersionedEnvelopeStorageCodec<Data> & Readonly<{
  /** The version this build writes; a stored higher version comes from a newer build. */
  schemaVersion: number;
}>;

export function encodeFavoriteListPreference(value: WikiEntryId[]): string {
  return favoriteListStorageCodec.encodeJson(value);
}

export function encodeVersionPreference(value: VersionKey): string {
  return versionStorageCodec.encodeJson(value);
}

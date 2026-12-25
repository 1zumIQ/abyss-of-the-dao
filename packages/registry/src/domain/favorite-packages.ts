import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

/**
 * The browser's favorited Workshop packages. Wiki and Workshop share an origin
 * in Preview and Production, so the key is distinct from the Wiki's character
 * favorites (`daoyuan_character_gallery_favorites`).
 */
export const FAVORITE_PACKAGES_STORAGE_KEY = 'daoyuan_workshop_package_favorites';

const FAVORITE_PACKAGES_STORAGE_SCHEMA_VERSION = 1 as const;

/** v1: package IDs in the order they were favorited, without duplicates. */
export const favoritePackagesStorageCodec = createSingleVersionEnvelopeCodec({
  schemaVersion: FAVORITE_PACKAGES_STORAGE_SCHEMA_VERSION,
  dataSchema: z.array(packageIdSchemaV1),
});

/**
 * What stored bytes mean to this reader. Malformed and future-version bytes
 * are `unreadable`: they are kept as they are and never overwritten.
 */
export type StoredFavoritePackages =
  | Readonly<{ readable: true; packageIds: readonly string[] }>
  | Readonly<{ readable: false }>;

export function decodeStoredFavoritePackages(raw: string | null): StoredFavoritePackages {
  if (raw === null) return { readable: true, packageIds: [] };
  const decoded = favoritePackagesStorageCodec.safeDecodeJson(raw);
  return decoded.success
    ? { readable: true, packageIds: [...new Set(decoded.data.data)] }
    : { readable: false };
}

export function encodeFavoritePackages(packageIds: readonly string[]): string {
  return favoritePackagesStorageCodec.encodeJson([...new Set(packageIds)]);
}

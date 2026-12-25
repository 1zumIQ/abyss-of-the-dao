import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
  versionPath,
} from '@daoyuan/content/versioning';
import { decodeCanonicalBase64Url, encodeBase64Url } from '@daoyuan/schema/base64';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { wikiEntryIdSchema, type WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import * as z from 'zod';
import { normalizeOrigin, parseOriginList } from '@daoyuan/http/origins';
import { favoriteIdsFromNames } from '@/features/preferences/favorite-names';

const MIGRATION_SCHEMA_VERSION = 3;
export const MIGRATION_DISMISS_SESSION_KEY = 'daoyuan_domain_migration_dismissed';
export const MIGRATION_STARTED_STORAGE_KEY = 'daoyuan_domain_migration_started_at';
export const MIGRATION_IMPORTED_STORAGE_KEY = 'daoyuan_domain_migration_imported_at';

const MIGRATION_MAX_JSON_BYTES = 1024;
const MIGRATION_MAX_CODE_LENGTH = 1400;
export const MIGRATION_MAX_FAVORITES = 50;

type MigrationPayload = z.output<typeof migrationPayloadDataSchema>;

export type MigrationResult<T> = {
  ok: true;
  value: T;
} | {
  ok: false;
  code: MigrationDiagnosticCode;
};

type MigrationDiagnosticCode =
  | 'enter_migration_code' | 'invalid_migration_code_format' | 'invalid_migration_code_content'
  | 'invalid_migration_data' | 'invalid_migration_favorites'
  | 'migration_favorite_limit_exceeded' | 'migration_data_too_large_to_encode'
  | 'migration_code_too_long_to_encode' | 'migration_code_too_long' | 'migration_data_too_large'
  | 'unsupported_migration_code_version' | 'migration_domain_unconfigured'
  | 'migration_storage_unavailable' | 'migration_storage_not_saved' | 'migration_favorites_unreadable';

const DEFAULT_RETURN_TO = versionPath(DEFAULT_VERSION_KEY);

export function migrationOk<T>(value: T): MigrationResult<T> {
  return { ok: true, value };
}

export function migrationFailure<T = never>(code: MigrationDiagnosticCode): MigrationResult<T> {
  return { ok: false, code };
}

export function sanitizeReturnToPath(value: unknown, fallback = DEFAULT_RETURN_TO): string {
  if (typeof value !== 'string') return fallback;
  if (!value.startsWith('/') || value.startsWith('//')) return fallback;
  if (value.includes('#')) return fallback;

  try {
    const parsed = new URL(value, 'https://daoyuan.local');
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return fallback;
  }
}

export function mergeImportedFavoriteLists(
  importedFavorites: WikiEntryId[],
  existingFavorites: WikiEntryId[],
): WikiEntryId[] {
  return [...new Set([...importedFavorites, ...existingFavorites])];
}

const migrationFavoritesSchema = z.array(wikiEntryIdSchema)
  .max(MIGRATION_MAX_FAVORITES)
  .transform((ids) => [...new Set(ids)]);

// Frozen: flat v1 and Envelope v2 carry favorites by character name.
const migrationPayloadDataV2Schema = z.object({
  favorites: z.array(z.string().min(1).max(80)).max(50),
  defaultVersion: z.unknown().transform(normalizeVersionKey).optional(),
  returnTo: z.preprocess((value) => sanitizeReturnToPath(value), z.string()),
  exportedAt: z.string(),
});

const migrationPayloadDataSchema = migrationPayloadDataV2Schema.extend({ favorites: migrationFavoritesSchema });

const migrationPayloadV1Schema = z.object({
  schemaVersion: z.literal(1),
  ...migrationPayloadDataV2Schema.shape,
}).transform(({ schemaVersion, ...data }) => ({ schemaVersion, data }));

const migrationPayloadCodec = createVersionedEnvelopeCodec({
  schemaVersion: MIGRATION_SCHEMA_VERSION,
  dataSchema: migrationPayloadDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    migrationPayloadV1Schema,
    createEnvelopeSchema(2, migrationPayloadDataV2Schema),
    createEnvelopeSchema(MIGRATION_SCHEMA_VERSION, migrationPayloadDataSchema),
  ]),
  migrate: (persisted) => ({ ...persisted.data, favorites: favoriteIdsFromNames(persisted.data.favorites) }),
});

export function buildMigrationCode(input: {
  favorites: unknown;
  defaultVersion?: unknown;
  returnTo?: unknown;
  exportedAt?: string;
}): MigrationResult<string> {
  if (!Array.isArray(input.favorites)) {
    return migrationFailure('invalid_migration_favorites');
  }
  // Export salvages strings from corrupt storage. Import validates every item.
  const favorites = new Set<WikiEntryId>();
  for (const item of input.favorites) {
    if (typeof item !== 'string') continue;
    if (!wikiEntryIdSchema.safeParse(item).success) {
      return migrationFailure('invalid_migration_favorites');
    }
    favorites.add(item);
  }
  if (favorites.size > MIGRATION_MAX_FAVORITES) {
    return migrationFailure('migration_favorite_limit_exceeded');
  }

  let json: string;
  try {
    json = migrationPayloadCodec.encodeJson({
      favorites: [...favorites],
      defaultVersion: normalizeVersionKey(input.defaultVersion),
      returnTo: sanitizeReturnToPath(input.returnTo),
      exportedAt: input.exportedAt ?? new Date().toISOString(),
    });
  } catch {
    return migrationFailure('invalid_migration_data');
  }
  const bytes = new TextEncoder().encode(json);

  if (bytes.length > MIGRATION_MAX_JSON_BYTES) {
    return migrationFailure('migration_data_too_large_to_encode');
  }

  const code = encodeBase64Url(bytes);
  if (code.length > MIGRATION_MAX_CODE_LENGTH) {
    return migrationFailure('migration_code_too_long_to_encode');
  }

  return migrationOk(code);
}

export function decodeMigrationCode(code: string): MigrationResult<MigrationPayload> {
  const trimmed = code.trim();
  if (trimmed.length > MIGRATION_MAX_CODE_LENGTH) {
    return migrationFailure('migration_code_too_long');
  }

  const bytes = trimmed ? decodeCanonicalBase64Url(trimmed) : null;
  if (bytes === null) {
    return migrationFailure('invalid_migration_code_format');
  }

  if (bytes.length > MIGRATION_MAX_JSON_BYTES) {
    return migrationFailure('migration_data_too_large');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return migrationFailure('invalid_migration_code_content');
  }

  const version = z.object({ schemaVersion: z.number() }).safeParse(parsed);
  if (
    version.success
    && version.data.schemaVersion !== 1
    && version.data.schemaVersion !== 2
    && version.data.schemaVersion !== MIGRATION_SCHEMA_VERSION
  ) {
    return migrationFailure('unsupported_migration_code_version');
  }

  const decoded = migrationPayloadCodec.safeDecode(parsed);
  return decoded.success ? migrationOk(decoded.data.data) : migrationFailure('invalid_migration_code_content');
}

export function isConfiguredLegacyOrigin(currentOrigin: string, configuredLegacyOrigins: string | undefined): boolean {
  const normalizedCurrent = normalizeOrigin(currentOrigin);
  if (!normalizedCurrent) return false;
  return parseOriginList(configuredLegacyOrigins).includes(normalizedCurrent);
}

export function buildMigrationImportUrl(canonicalOrigin: string, code: string): MigrationResult<string> {
  const normalizedOrigin = normalizeOrigin(canonicalOrigin);
  if (!normalizedOrigin) {
    return migrationFailure('migration_domain_unconfigured');
  }

  return migrationOk(`${normalizedOrigin}/migrate#import=${code}`);
}

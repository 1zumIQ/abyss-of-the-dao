import {
  DEFAULT_VERSION_KEY,
  normalizeVersionKey,
  versionPath,
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { wikiEntryIdSchema, type WikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { z } from 'zod';
import { normalizeOrigin, parseOriginList } from '@daoyuan/http/origins';
import { favoriteIdsFromNames } from '@/features/preferences/favorite-names';

const MIGRATION_SCHEMA_VERSION = 3;
export const MIGRATION_DISMISS_SESSION_KEY = 'daoyuan_domain_migration_dismissed';
export const MIGRATION_STARTED_STORAGE_KEY = 'daoyuan_domain_migration_started_at';
export const MIGRATION_IMPORTED_STORAGE_KEY = 'daoyuan_domain_migration_imported_at';

const MIGRATION_MAX_JSON_BYTES = 1024;
const MIGRATION_MAX_CODE_LENGTH = 1400;
export const MIGRATION_MAX_FAVORITES = 50;

export type MigrationPayload = {
  favorites: WikiEntryId[];
  defaultVersion?: VersionKey;
  returnTo: string;
  exportedAt: string;
};

export type MigrationResult<T> = {
  ok: true;
  value: T;
} | {
  ok: false;
  code: MigrationDiagnosticCode;
  error: string;
};

export type MigrationDiagnosticCode =
  | 'enter_migration_code' | 'invalid_migration_code_format' | 'invalid_migration_code_content'
  | 'invalid_migration_data' | 'invalid_migration_favorites'
  | 'migration_favorite_limit_exceeded' | 'migration_data_too_large_to_encode'
  | 'migration_code_too_long_to_encode' | 'migration_code_too_long' | 'migration_data_too_large'
  | 'unsupported_migration_code_version' | 'migration_domain_unconfigured'
  | 'migration_storage_unavailable' | 'migration_storage_not_saved' | 'migration_favorites_unreadable';

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const DEFAULT_RETURN_TO = versionPath(DEFAULT_VERSION_KEY);

function ok<T>(value: T): MigrationResult<T> {
  return { ok: true, value };
}

function fail<T = never>(code: MigrationDiagnosticCode, error: string): MigrationResult<T> {
  return { ok: false, code, error };
}

function getTextEncoder(): TextEncoder {
  return new TextEncoder();
}

function getTextDecoder(): TextDecoder {
  return new TextDecoder('utf-8', { fatal: true });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;

  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }

  if (typeof btoa === 'function') {
    return btoa(binary);
  }

  const maybeBuffer = (globalThis as typeof globalThis & {
    Buffer?: { from(value: Uint8Array): { toString(encoding: 'base64'): string } };
  }).Buffer;

  if (!maybeBuffer) {
    throw new Error('Base64 encoder is unavailable.');
  }

  return maybeBuffer.from(bytes).toString('base64');
}

function base64ToBytes(base64: string): Uint8Array {
  let binary: string;

  if (typeof atob === 'function') {
    binary = atob(base64);
  } else {
    const maybeBuffer = (globalThis as typeof globalThis & {
      Buffer?: { from(value: string, encoding: 'base64'): Uint8Array };
    }).Buffer;

    if (!maybeBuffer) {
      throw new Error('Base64 decoder is unavailable.');
    }

    binary = String.fromCharCode(...maybeBuffer.from(base64, 'base64'));
  }

  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

function toBase64Url(base64: string): string {
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(code: string): MigrationResult<string> {
  const trimmed = code.trim();
  if (!trimmed || !BASE64URL_PATTERN.test(trimmed)) {
    return fail('invalid_migration_code_format', 'Invalid migration code format.');
  }

  const remainder = trimmed.length % 4;
  if (remainder === 1) {
    return fail('invalid_migration_code_format', 'Invalid migration code format.');
  }

  const padding = remainder === 0 ? '' : '='.repeat(4 - remainder);
  return ok(trimmed.replace(/-/g, '+').replace(/_/g, '/') + padding);
}

function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];

  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    unique.push(value);
  }

  return unique;
}

export function validateMigrationFavorites(value: unknown, options: { filterInvalidTypes?: boolean } = {}): MigrationResult<WikiEntryId[]> {
  if (!Array.isArray(value)) {
    return fail('invalid_migration_favorites', 'Invalid favorites in migration data.');
  }

  const favorites: WikiEntryId[] = [];

  for (const item of value) {
    if (typeof item !== 'string') {
      if (options.filterInvalidTypes) continue;
      return fail('invalid_migration_favorites', 'Invalid favorites in migration data.');
    }

    if (!wikiEntryIdSchema.safeParse(item).success) {
      return fail('invalid_migration_favorites', 'Invalid favorites in migration data.');
    }

    favorites.push(item);
  }

  const uniqueFavorites = uniqueStrings(favorites);

  if (uniqueFavorites.length > MIGRATION_MAX_FAVORITES) {
    return fail('migration_favorite_limit_exceeded', 'The number of favorites exceeds the migration limit.');
  }

  return ok(uniqueFavorites);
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
  return uniqueStrings([...importedFavorites, ...existingFavorites]);
}

const migrationFavoritesSchema = z.array(wikiEntryIdSchema)
  .max(MIGRATION_MAX_FAVORITES)
  .transform(uniqueStrings);

const migrationDefaultVersionSchema = z.preprocess(
  (value) => normalizeVersionKey(value),
  z.custom<VersionKey>((value) => normalizeVersionKey(value) === value).optional(),
);

const migrationPayloadDataSchema = z.object({
  favorites: migrationFavoritesSchema,
  defaultVersion: migrationDefaultVersionSchema,
  returnTo: z.preprocess((value) => sanitizeReturnToPath(value), z.string()),
  exportedAt: z.string(),
});

// Frozen: flat v1 and Envelope v2 carry favorites by character name.
const migrationFavoriteNamesSchema = z.array(z.string().min(1).max(80)).max(50);

const migrationPayloadDataV2Schema = z.object({
  favorites: migrationFavoriteNamesSchema,
  defaultVersion: migrationDefaultVersionSchema,
  returnTo: z.preprocess((value) => sanitizeReturnToPath(value), z.string()),
  exportedAt: z.string(),
});

const migrationPayloadV1Schema = z.object({
  schemaVersion: z.literal(1),
  favorites: migrationFavoriteNamesSchema,
  defaultVersion: migrationDefaultVersionSchema,
  returnTo: z.preprocess((value) => sanitizeReturnToPath(value), z.string()),
  exportedAt: z.string(),
}).transform(({ schemaVersion: _schemaVersion, ...data }) => ({
  schemaVersion: 1 as const,
  data,
}));

const migrationPayloadCodec = createVersionedEnvelopeCodec({
  schemaVersion: MIGRATION_SCHEMA_VERSION,
  dataSchema: migrationPayloadDataSchema,
  persistedSchema: z.union([
    migrationPayloadV1Schema,
    createEnvelopeSchema(2, migrationPayloadDataV2Schema),
    createEnvelopeSchema(MIGRATION_SCHEMA_VERSION, migrationPayloadDataSchema),
  ]),
  migrate: (persisted) => (
    persisted.schemaVersion === MIGRATION_SCHEMA_VERSION
      ? persisted.data
      : { ...persisted.data, favorites: favoriteIdsFromNames(persisted.data.favorites) }
  ),
});

export function createMigrationPayload(input: {
  favorites: unknown;
  defaultVersion?: unknown;
  returnTo?: unknown;
  exportedAt?: string;
}): MigrationResult<MigrationPayload> {
  const favorites = validateMigrationFavorites(input.favorites, { filterInvalidTypes: true });
  if (!favorites.ok) return favorites;

  const defaultVersion = normalizeVersionKey(input.defaultVersion);
  const payload: MigrationPayload = {
    favorites: favorites.value,
    returnTo: sanitizeReturnToPath(input.returnTo),
    exportedAt: input.exportedAt ?? new Date().toISOString(),
  };

  if (defaultVersion) {
    payload.defaultVersion = defaultVersion;
  }

  const encoded = encodeMigrationPayload(payload);
  if (!encoded.ok) return encoded;

  return ok(payload);
}

export function encodeMigrationPayload(payload: MigrationPayload): MigrationResult<string> {
  let json: string;
  try {
    json = migrationPayloadCodec.encodeJson(payload);
  } catch {
    return fail('invalid_migration_data', 'Invalid migration data.');
  }
  const bytes = getTextEncoder().encode(json);

  if (bytes.length > MIGRATION_MAX_JSON_BYTES) {
    return fail('migration_data_too_large_to_encode', 'Migration data is too large to create a migration code.');
  }

  const code = toBase64Url(bytesToBase64(bytes));
  if (code.length > MIGRATION_MAX_CODE_LENGTH) {
    return fail('migration_code_too_long_to_encode', 'The migration code is too long to continue.');
  }

  return ok(code);
}

export function decodeMigrationCode(code: string): MigrationResult<MigrationPayload> {
  const trimmed = code.trim();
  if (trimmed.length > MIGRATION_MAX_CODE_LENGTH) {
    return fail('migration_code_too_long', 'The migration code is too long.');
  }

  const base64 = fromBase64Url(trimmed);
  if (!base64.ok) return base64;

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(base64.value);
  } catch {
    return fail('invalid_migration_code_format', 'Invalid migration code format.');
  }

  if (bytes.length > MIGRATION_MAX_JSON_BYTES) {
    return fail('migration_data_too_large', 'Migration data is too large.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(getTextDecoder().decode(bytes));
  } catch {
    return fail('invalid_migration_code_content', 'Invalid migration code content.');
  }

  const version = z.object({ schemaVersion: z.number() }).safeParse(parsed);
  if (
    version.success
    && version.data.schemaVersion !== 1
    && version.data.schemaVersion !== 2
    && version.data.schemaVersion !== MIGRATION_SCHEMA_VERSION
  ) {
    return fail('unsupported_migration_code_version', 'Migration code version is not supported.');
  }

  const decoded = migrationPayloadCodec.safeDecode(parsed);
  return decoded.success ? ok(decoded.data.data) : fail('invalid_migration_code_content', 'Invalid migration code content.');
}

export function buildMigrationCode(input: {
  favorites: unknown;
  defaultVersion?: unknown;
  returnTo?: unknown;
  exportedAt?: string;
}): MigrationResult<string> {
  const payload = createMigrationPayload(input);
  if (!payload.ok) return payload;
  return encodeMigrationPayload(payload.value);
}

export function isConfiguredLegacyOrigin(currentOrigin: string, configuredLegacyOrigins: string | undefined): boolean {
  const normalizedCurrent = normalizeOrigin(currentOrigin);
  if (!normalizedCurrent) return false;
  return parseOriginList(configuredLegacyOrigins).includes(normalizedCurrent);
}

export function buildMigrationImportUrl(canonicalOrigin: string, code: string): MigrationResult<string> {
  const normalizedOrigin = normalizeOrigin(canonicalOrigin);
  if (!normalizedOrigin) {
    return fail('migration_domain_unconfigured', 'The new domain has not been configured. Navigation is unavailable.');
  }

  return ok(`${normalizedOrigin}/migrate#import=${code}`);
}

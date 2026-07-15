import { DEFAULT_VERSION_KEY, normalizeVersionKey, type VersionKey } from '@/modules/catalog/versioning';
import { versionPath } from '@/modules/catalog/versioning';

export const MIGRATION_SCHEMA_VERSION = 1;
export const MIGRATION_DISMISS_SESSION_KEY = 'daoyuan_domain_migration_dismissed';
export const MIGRATION_STARTED_STORAGE_KEY = 'daoyuan_domain_migration_started_at';
export const MIGRATION_IMPORTED_STORAGE_KEY = 'daoyuan_domain_migration_imported_at';

export const MIGRATION_MAX_JSON_BYTES = 1024;
export const MIGRATION_MAX_CODE_LENGTH = 1400;
export const MIGRATION_MAX_FAVORITES = 50;
export const MIGRATION_MAX_FAVORITE_NAME_LENGTH = 80;

export type MigrationPayload = {
  schemaVersion: typeof MIGRATION_SCHEMA_VERSION;
  favorites: string[];
  defaultVersion?: VersionKey;
  returnTo: string;
  exportedAt: string;
};

export type MigrationResult<T> = {
  ok: true;
  value: T;
} | {
  ok: false;
  error: string;
};

type RawMigrationPayload = Record<string, unknown>;

const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const DEFAULT_RETURN_TO = versionPath(DEFAULT_VERSION_KEY);

function ok<T>(value: T): MigrationResult<T> {
  return { ok: true, value };
}

function fail<T = never>(error: string): MigrationResult<T> {
  return { ok: false, error };
}

function isRecord(value: unknown): value is RawMigrationPayload {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
    return fail('迁移码格式无效。');
  }

  const remainder = trimmed.length % 4;
  if (remainder === 1) {
    return fail('迁移码格式无效。');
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

export function validateMigrationFavorites(value: unknown, options: { filterInvalidTypes?: boolean } = {}): MigrationResult<string[]> {
  if (!Array.isArray(value)) {
    return fail('迁移数据中的收藏格式无效。');
  }

  const favorites: string[] = [];

  for (const item of value) {
    if (typeof item !== 'string') {
      if (options.filterInvalidTypes) continue;
      return fail('迁移数据中的收藏格式无效。');
    }

    if (!item || item.length > MIGRATION_MAX_FAVORITE_NAME_LENGTH) {
      return fail('收藏名称超出迁移限制。');
    }

    favorites.push(item);
  }

  const uniqueFavorites = uniqueStrings(favorites);

  if (uniqueFavorites.length > MIGRATION_MAX_FAVORITES) {
    return fail('收藏数量超出迁移限制。');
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

export function mergeImportedFavoriteLists(importedFavorites: string[], existingFavorites: string[]): string[] {
  return uniqueStrings([...importedFavorites, ...existingFavorites]);
}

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
    schemaVersion: MIGRATION_SCHEMA_VERSION,
    favorites: favorites.value,
    returnTo: sanitizeReturnToPath(input.returnTo),
    exportedAt: input.exportedAt ?? new Date().toISOString(),
  };

  if (defaultVersion) {
    payload.defaultVersion = defaultVersion;
  }

  const encoded = encodeMigrationPayload(payload);
  if (!encoded.ok) return fail(encoded.error);

  return ok(payload);
}

export function encodeMigrationPayload(payload: MigrationPayload): MigrationResult<string> {
  const json = JSON.stringify(payload);
  const bytes = getTextEncoder().encode(json);

  if (bytes.length > MIGRATION_MAX_JSON_BYTES) {
    return fail('迁移数据过大，无法生成迁移码。');
  }

  const code = toBase64Url(bytesToBase64(bytes));
  if (code.length > MIGRATION_MAX_CODE_LENGTH) {
    return fail('迁移码过长，无法继续。');
  }

  return ok(code);
}

export function decodeMigrationCode(code: string): MigrationResult<MigrationPayload> {
  const trimmed = code.trim();
  if (trimmed.length > MIGRATION_MAX_CODE_LENGTH) {
    return fail('迁移码过长。');
  }

  const base64 = fromBase64Url(trimmed);
  if (!base64.ok) return fail(base64.error);

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(base64.value);
  } catch {
    return fail('迁移码格式无效。');
  }

  if (bytes.length > MIGRATION_MAX_JSON_BYTES) {
    return fail('迁移数据过大。');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(getTextDecoder().decode(bytes));
  } catch {
    return fail('迁移码内容无效。');
  }

  if (!isRecord(parsed)) {
    return fail('迁移码内容无效。');
  }

  if (parsed.schemaVersion !== MIGRATION_SCHEMA_VERSION) {
    return fail('迁移码版本不受支持。');
  }

  const favorites = validateMigrationFavorites(parsed.favorites);
  if (!favorites.ok) return favorites;

  if (typeof parsed.exportedAt !== 'string') {
    return fail('迁移码内容无效。');
  }

  const defaultVersion = normalizeVersionKey(parsed.defaultVersion);
  const payload: MigrationPayload = {
    schemaVersion: MIGRATION_SCHEMA_VERSION,
    favorites: favorites.value,
    returnTo: sanitizeReturnToPath(parsed.returnTo),
    exportedAt: parsed.exportedAt,
  };

  if (defaultVersion) {
    payload.defaultVersion = defaultVersion;
  }

  return ok(payload);
}

export function buildMigrationCode(input: {
  favorites: unknown;
  defaultVersion?: unknown;
  returnTo?: unknown;
  exportedAt?: string;
}): MigrationResult<string> {
  const payload = createMigrationPayload(input);
  if (!payload.ok) return fail(payload.error);
  return encodeMigrationPayload(payload.value);
}

export function normalizeOrigin(value: string | undefined): string | undefined {
  if (!value) return undefined;

  try {
    return new URL(value.trim()).origin;
  } catch {
    return undefined;
  }
}

export function parseOriginList(value: string | undefined): string[] {
  const origins = new Set<string>();

  for (const item of value?.split(',') ?? []) {
    const origin = normalizeOrigin(item);
    if (origin) origins.add(origin);
  }

  return [...origins];
}

export function isConfiguredLegacyOrigin(currentOrigin: string, configuredLegacyOrigins: string | undefined): boolean {
  const normalizedCurrent = normalizeOrigin(currentOrigin);
  if (!normalizedCurrent) return false;
  return parseOriginList(configuredLegacyOrigins).includes(normalizedCurrent);
}

export function buildMigrationImportUrl(canonicalOrigin: string, code: string): MigrationResult<string> {
  const normalizedOrigin = normalizeOrigin(canonicalOrigin);
  if (!normalizedOrigin) {
    return fail('尚未配置新域名，无法跳转。');
  }

  return ok(`${normalizedOrigin}/migrate#import=${code}`);
}

export function hasMeaningfulStoredDefaultVersion(rawStoredVersion: string | null, currentDefault: VersionKey = DEFAULT_VERSION_KEY): boolean {
  if (!rawStoredVersion) return false;

  try {
    const storedVersion = normalizeVersionKey(JSON.parse(rawStoredVersion));
    return Boolean(storedVersion && storedVersion !== currentDefault);
  } catch {
    return false;
  }
}

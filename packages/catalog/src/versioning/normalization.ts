import {
  DEFAULT_VERSION_KEY,
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from './policy';
import {
  isRegisteredVersionKey,
  type RegisteredVersionKey,
} from './registry';

const PUBLISHED_VERSION_KEY_SET = new Set<string>(PUBLISHED_VERSION_KEYS);

export function normalizeVersionKey(value: unknown): PublishedVersionKey | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  return PUBLISHED_VERSION_KEY_SET.has(normalized)
    ? normalized as PublishedVersionKey
    : undefined;
}

export function versionKeyOrDefault(
  value: unknown,
  fallback: PublishedVersionKey = DEFAULT_VERSION_KEY,
): PublishedVersionKey {
  return normalizeVersionKey(value) ?? fallback;
}

export function isConcreteVersionKey(value: unknown): value is RegisteredVersionKey {
  return isRegisteredVersionKey(value);
}

export function resolveConcreteVersionKey(version: RegisteredVersionKey): RegisteredVersionKey {
  return version;
}

export function versionPath(version: PublishedVersionKey): `/${PublishedVersionKey}` {
  return `/${version}`;
}

import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from './policy';
import { normalizeRegisteredVersionKey } from './registry';

const PUBLISHED_VERSION_KEY_SET = new Set<string>(PUBLISHED_VERSION_KEYS);

export function normalizeVersionKey(value: unknown): PublishedVersionKey | undefined {
  const normalized = normalizeRegisteredVersionKey(value);
  return normalized && PUBLISHED_VERSION_KEY_SET.has(normalized)
    ? normalized as PublishedVersionKey
    : undefined;
}

export function versionPath(version: PublishedVersionKey): `/${PublishedVersionKey}` {
  return `/${version}`;
}

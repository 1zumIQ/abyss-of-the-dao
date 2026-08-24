import 'server-only';

import {
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';

export function requireWikiCatalogVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}

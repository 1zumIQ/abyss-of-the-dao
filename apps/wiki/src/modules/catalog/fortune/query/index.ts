import 'server-only';

import {
  loadFortuneIndex,
  type DatasetFortuneIndex,
} from '@daoyuan/catalog-data/server';
import {
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';

export async function getFortuneData(versionValue: unknown): Promise<DatasetFortuneIndex> {
  const version = requireServerVersion(versionValue);
  return loadFortuneIndex(version);
}

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}

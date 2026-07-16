import 'server-only';

import { loadFortuneIndex } from '@daoyuan/catalog-data/server';
import {
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import type { FortuneData } from '@daoyuan/catalog/fortune/domain';

export async function getFortuneData(versionValue: unknown): Promise<FortuneData> {
  const version = requireServerVersion(versionValue);
  return loadFortuneIndex(version);
}

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}

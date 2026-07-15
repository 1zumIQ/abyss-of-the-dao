import 'server-only';

import { loadFortuneIndex } from '@/modules/catalog/data/server';
import {
  normalizeVersionKey,
  type VersionKey,
} from '@/modules/catalog/versioning';
import type { FortuneData } from '@/modules/catalog/fortune/domain';

export async function getFortuneData(versionValue: unknown): Promise<FortuneData> {
  const version = requireServerVersion(versionValue);
  return loadFortuneIndex(version);
}

function requireServerVersion(value: unknown): VersionKey {
  const version = normalizeVersionKey(value);
  if (!version) throw new Error('Invalid version');
  return version;
}

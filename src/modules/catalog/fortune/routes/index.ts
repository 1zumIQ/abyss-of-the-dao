import type { VersionKey } from '@/modules/catalog/versioning';

export function fortuneIndexPath(version: VersionKey): `/${VersionKey}/fortunes` {
  return `/${version}/fortunes`;
}

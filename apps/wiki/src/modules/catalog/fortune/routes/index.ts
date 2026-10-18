import type { VersionKey } from '@daoyuan/catalog/versioning';

export function fortuneIndexPath(version: VersionKey): `/${VersionKey}/fortunes` {
  return `/${version}/fortunes`;
}

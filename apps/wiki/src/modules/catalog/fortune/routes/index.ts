import type { VersionKey } from '@daoyuan/content/versioning';

export function fortuneIndexPath(version: VersionKey): `/${VersionKey}/fortunes` {
  return `/${version}/fortunes`;
}

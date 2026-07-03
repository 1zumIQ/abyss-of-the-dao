import type { VersionKey } from '../config/versions';

export function fortuneIndexPath(version: VersionKey): `/${VersionKey}/fortunes` {
  return `/${version}/fortunes`;
}

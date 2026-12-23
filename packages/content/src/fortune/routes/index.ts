import type { ConcreteVersionKey } from '@daoyuan/content/versioning';

/** A version's fortunes; no other source has them. */
export function fortuneIndexPath<Version extends ConcreteVersionKey>(version: Version): `/${Version}/fortunes` {
  return `/${version}/fortunes`;
}

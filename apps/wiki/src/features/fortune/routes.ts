import type { VersionKey } from '@daoyuan/content/versioning';

export function fortuneDescriptionsPath(
  version: VersionKey,
  revision: string,
): string {
  return `/api/v1/catalog/${version}/fortunes/descriptions?revision=${encodeURIComponent(revision)}`;
}

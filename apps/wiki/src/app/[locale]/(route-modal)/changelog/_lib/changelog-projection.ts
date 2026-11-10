import 'server-only';

import { normalizeVersionKey } from '@daoyuan/content/versioning';
import { wikiCatalogSource } from '@/platform/catalog';
import type { ChangelogItem } from './changelog-item';

export type PublishedChangelogItem = ChangelogItem;

export type ChangelogNavigationItem = Pick<PublishedChangelogItem, 'version' | 'label'>;

export async function getPublishedChangelog(): Promise<PublishedChangelogItem[]> {
  return (await wikiCatalogSource.loadCatalogChangelog()).flatMap((entry) => {
    const version = normalizeVersionKey(entry.version);
    return version ? [{ ...entry, version }] : [];
  });
}

export function projectChangelogNavigation(
  changelog: readonly PublishedChangelogItem[],
): ChangelogNavigationItem[] {
  return changelog.map(({ version, label }) => ({ version, label }));
}

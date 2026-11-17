import 'server-only';

import { loadPublishedVersionKeys, wikiCatalogSource } from '@/platform/catalog';
import type { ChangelogItem } from './changelog-item';

export type PublishedChangelogItem = ChangelogItem;

export type ChangelogNavigationItem = Pick<PublishedChangelogItem, 'version' | 'label'>;

/** The changelog entries of the versions the Wiki publishes. */
export async function getPublishedChangelog(): Promise<PublishedChangelogItem[]> {
  const [entries, published] = await Promise.all([
    wikiCatalogSource.loadCatalogChangelog(),
    loadPublishedVersionKeys(),
  ]);
  return entries.flatMap((entry) => {
    const version = published.find((key) => key === entry.version);
    return version ? [{ ...entry, version }] : [];
  });
}

export function projectChangelogNavigation(
  changelog: readonly PublishedChangelogItem[],
): ChangelogNavigationItem[] {
  return changelog.map(({ version, label }) => ({ version, label }));
}

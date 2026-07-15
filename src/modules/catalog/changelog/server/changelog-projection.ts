import 'server-only';

import { loadCatalogChangelog } from '@/modules/catalog/data/server';
import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';
import type { ChangelogItem } from '../internal/changelog-item';

export type PublishedChangelogItem = ChangelogItem;

export type ChangelogNavigationItem = Pick<PublishedChangelogItem, 'version' | 'label'>;

export function getPublishedChangelog(): PublishedChangelogItem[] {
  const publishedEntries = loadCatalogChangelog().filter(({ version }) => (
    PUBLISHED_VERSION_KEYS.some((publishedVersion) => publishedVersion === version)
  ));

  return [...publishedEntries] as unknown as PublishedChangelogItem[];
}

export function getChangelogNavigationItems(): ChangelogNavigationItem[] {
  return getPublishedChangelog().map(({ version, label }) => ({ version, label }));
}

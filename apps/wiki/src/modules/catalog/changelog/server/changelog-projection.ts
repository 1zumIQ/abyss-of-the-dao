import 'server-only';

import { loadCatalogChangelog } from '@daoyuan/catalog-data/server';
import { normalizeVersionKey } from '@daoyuan/catalog/versioning';
import type { ChangelogItem } from '../internal/changelog-item';

export type PublishedChangelogItem = ChangelogItem;

export type ChangelogNavigationItem = Pick<PublishedChangelogItem, 'version' | 'label'>;

export function getPublishedChangelog(): PublishedChangelogItem[] {
  return loadCatalogChangelog().flatMap((entry) => {
    const version = normalizeVersionKey(entry.version);
    return version ? [{ ...entry, version }] : [];
  });
}

export function getChangelogNavigationItems(): ChangelogNavigationItem[] {
  return getPublishedChangelog().map(({ version, label }) => ({ version, label }));
}

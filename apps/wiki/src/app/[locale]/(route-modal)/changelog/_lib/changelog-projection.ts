import 'server-only';

import { loadPublishedVersionKeys, wikiCatalogSource } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { ChangelogItem } from './changelog-item';

export type PublishedChangelogItem = ChangelogItem;

export type ChangelogNavigationItem = Pick<PublishedChangelogItem, 'version' | 'label'>;

/** The changelog entries of the versions the Wiki publishes. */
export function getPublishedChangelog(): Promise<PublishedChangelogItem[]> {
  return runPromise(Effect.gen(function* () {
    const [entries, published] = yield* Effect.all([
      portStep(() => wikiCatalogSource.loadCatalogChangelog()),
      portStep(() => loadPublishedVersionKeys()),
    ], { concurrency: 'unbounded' });
    return entries.flatMap((entry) => {
      const version = published.find((key) => key === entry.version);
      return version ? [{ ...entry, version }] : [];
    });
  }));
}

export function projectChangelogNavigation(
  changelog: readonly PublishedChangelogItem[],
): ChangelogNavigationItem[] {
  return changelog.map(({ version, label }) => ({ version, label }));
}

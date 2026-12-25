import 'server-only';

import { loadPublishedVersionKeys, wikiCatalogSource } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { toWikiAvatarSource } from '@/shared/character/portrait';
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
      return version ? [{
        version,
        label: entry.label,
        added: entry.added.map(({ name, gender, realm, affiliation, portrait }) => ({
          name, gender, realm, affiliation, portrait: toWikiAvatarSource(portrait),
        })),
        removed: entry.removed,
        updated: entry.updated.map(({ name, settings, textUpdatedFields, portrait, image }) => ({
          name,
          settings,
          textUpdatedFields,
          portrait: toWikiAvatarSource(portrait),
          ...(image ? { previousPortrait: toWikiAvatarSource(image.oldPortrait) } : {}),
        })),
      }] : [];
    });
  }));
}

export function projectChangelogNavigation(
  changelog: readonly PublishedChangelogItem[],
): ChangelogNavigationItem[] {
  return changelog.map(({ version, label }) => ({ version, label }));
}

import 'server-only';

import { loadPublishedVersionKeys, wikiCatalogAssetOrigin, wikiCatalogSource } from '@/platform/catalog';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { projectAssetUrl } from '@/shared/catalog/image-origin';
import type { ImageSource } from '@daoyuan/ui/image';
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
    const origin = wikiCatalogAssetOrigin();
    const avatar = (portrait: ImageSource) => toWikiAvatarSource(portrait, projectAssetUrl(portrait.url, origin));
    return entries.flatMap((entry) => {
      const version = published.find((key) => key === entry.version);
      return version ? [{
        version,
        label: entry.label,
        added: entry.added.map(({ name, gender, realm, affiliation, portrait }) => ({
          name, gender, realm, affiliation, portrait: avatar(portrait),
        })),
        removed: entry.removed,
        updated: entry.updated.map(({ name, settings, textUpdatedFields, portrait, image }) => ({
          name,
          settings,
          textUpdatedFields,
          portrait: avatar(portrait),
          ...(image ? { previousPortrait: avatar(image.oldPortrait) } : {}),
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

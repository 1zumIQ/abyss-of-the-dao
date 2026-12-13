import { notFound } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  createMarkdownSitemapResponse,
  renderAgentMarkdownSitemap,
} from '@daoyuan/publishing/markdown';
import { loadPublishedVersionKeys, wikiCatalogSource, wikiWorkshopDatasets } from '@/platform/catalog';
import { WIKI_ROOT_LAYOUT_CACHE_TAG } from '@/platform/catalog/page-refresh-target';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';
import { publicDiscoveryCacheHeaders } from '@/platform/publishing/server/discovery-headers';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export function markdownSitemap(includeWorkshop: boolean) {
  return runPromise(Effect.gen(function* () {
    if (!isAgentFriendlyEnabled(process.env)) notFound();
    // Newest version first, as the version selector orders them.
    const versions = [...(yield* portStep(() => loadPublishedVersionKeys()))].reverse();
    const [characters, lore] = includeWorkshop ? (yield* Effect.all([
      portStep(() => wikiWorkshopDatasets.findIndex('character')),
      portStep(() => wikiWorkshopDatasets.findIndex('lore')),
    ], { concurrency: 'unbounded' })) : [null, null];
    return createMarkdownSitemapResponse(
      (yield* portStep(() => renderAgentMarkdownSitemap(resolveMetadataBaseUrl(), wikiCatalogSource, versions, { characters, lore }))),
      publicDiscoveryCacheHeaders(['/sitemap.md', WIKI_ROOT_LAYOUT_CACHE_TAG]),
    );
  }));
}

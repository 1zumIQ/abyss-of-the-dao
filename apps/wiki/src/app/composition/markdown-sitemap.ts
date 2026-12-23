import {
  createMarkdownSitemapResponse,
  renderAgentMarkdownSitemap,
} from '@daoyuan/publishing/markdown';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { notFound } from 'next/navigation';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { wikiCatalogSource } from '@/platform/catalog';
import { WIKI_ROOT_LAYOUT_CACHE_TAG } from '@/platform/catalog/page-refresh-target';
import { discoverySources } from '@/platform/publishing/server/agent-markdown-routes';
import { publicDiscoveryCacheHeaders } from '@/platform/publishing/server/discovery-headers';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';

export function markdownSitemap(includeWorkshop: boolean) {
  return runPromise(Effect.gen(function* () {
    if (!isAgentFriendlyEnabled(process.env)) notFound();
    const { versions, workshop } = yield* discoverySources(includeWorkshop);
    return createMarkdownSitemapResponse(
      (yield* portStep(() => renderAgentMarkdownSitemap(resolveMetadataBaseUrl(), wikiCatalogSource, versions, workshop))),
      publicDiscoveryCacheHeaders(['/sitemap.md', WIKI_ROOT_LAYOUT_CACHE_TAG]),
    );
  }));
}

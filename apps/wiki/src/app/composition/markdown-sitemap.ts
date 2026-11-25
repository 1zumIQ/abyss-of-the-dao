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

export async function markdownSitemap(includeWorkshop: boolean) {
  if (!isAgentFriendlyEnabled(process.env)) notFound();
  // Newest version first, as the version selector orders them.
  const versions = [...await loadPublishedVersionKeys()].reverse();
  const [characters, lore] = includeWorkshop ? await Promise.all([
    wikiWorkshopDatasets.findIndex('character'),
    wikiWorkshopDatasets.findIndex('lore'),
  ]) : [null, null];
  return createMarkdownSitemapResponse(
    await renderAgentMarkdownSitemap(resolveMetadataBaseUrl(), wikiCatalogSource, versions, { characters, lore }),
    publicDiscoveryCacheHeaders(['/sitemap.md', WIKI_ROOT_LAYOUT_CACHE_TAG]),
  );
}

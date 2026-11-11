import { notFound } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  createMarkdownSitemapResponse,
  renderAgentMarkdownSitemap,
} from '@daoyuan/publishing/markdown';
import { loadPublishedVersionKeys, wikiCatalogSource, wikiWorkshopDatasets } from '@/platform/catalog';
import { resolveMetadataBaseUrl } from '@/platform/publishing/server/site-url';
import { publicDiscoveryCacheHeaders } from '@/platform/publishing/server/discovery-headers';

export const dynamic = 'force-static';
// Catalog content: finite revalidation, see "KV consistency and ISR" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 300;

export async function GET() {
  if (!isAgentFriendlyEnabled(process.env)) notFound();
  // Newest version first, as the version selector orders them.
  const versions = [...await loadPublishedVersionKeys()].reverse();
  const workshopDatasets = (await wikiWorkshopDatasets.list()).map(({ packageId, title, dataset }) => ({
    packageId,
    title,
    entries: dataset.entries,
  }));
  return createMarkdownSitemapResponse(
    await renderAgentMarkdownSitemap(resolveMetadataBaseUrl(), wikiCatalogSource, versions, workshopDatasets),
    publicDiscoveryCacheHeaders(),
  );
}

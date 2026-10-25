import { notFound } from 'next/navigation';
import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import {
  createMarkdownSitemapResponse,
  renderAgentMarkdownSitemap,
} from '@daoyuan/publishing/markdown';
import { resolveMetadataBaseUrl } from '@/modules/catalog/publishing/server/site-url';
import { publicDiscoveryCacheHeaders } from '@/modules/catalog/publishing/server/discovery-headers';

export const dynamic = 'force-static';

export async function GET() {
  if (!isAgentFriendlyEnabled(process.env)) notFound();
  return createMarkdownSitemapResponse(
    await renderAgentMarkdownSitemap(resolveMetadataBaseUrl()),
    publicDiscoveryCacheHeaders(),
  );
}

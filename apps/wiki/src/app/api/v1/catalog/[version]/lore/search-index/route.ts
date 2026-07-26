import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';

import { createWikiCatalogProjectionResponse } from '@/modules/catalog/client-data/server';
import { getLoreSearchIndexResource } from '@/modules/catalog/lore/query';

export const dynamic = 'force-static';
export const dynamicParams = false;

type LoreSearchIndexRouteContext = Readonly<{
  params: Promise<{ version: string }>;
}>;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export async function GET(
  _request: Request,
  context: LoreSearchIndexRouteContext,
) {
  const { version } = await context.params;
  const resource = await getLoreSearchIndexResource(version);
  return createWikiCatalogProjectionResponse(resource);
}

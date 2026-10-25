import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';

import { createWikiCatalogProjectionResponse } from '@daoyuan/catalog-data/server/projection';
import { getFortuneDescriptionsResource } from '@daoyuan/catalog-data/server/fortune';

export const dynamic = 'force-static';
export const dynamicParams = false;

type FortuneDescriptionsRouteContext = Readonly<{
  params: Promise<{ version: string }>;
}>;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export async function GET(
  _request: Request,
  context: FortuneDescriptionsRouteContext,
) {
  const { version } = await context.params;
  const resource = await getFortuneDescriptionsResource(version);
  return createWikiCatalogProjectionResponse(resource);
}

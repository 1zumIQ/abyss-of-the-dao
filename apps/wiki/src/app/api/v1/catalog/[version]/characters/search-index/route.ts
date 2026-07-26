import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';

import { createWikiCatalogProjectionResponse } from '@/modules/catalog/client-data/server';
import { getGallerySearchIndexResource } from '@/modules/catalog/gallery/server';

export const dynamic = 'force-static';
export const dynamicParams = false;

type GallerySearchIndexRouteContext = Readonly<{
  params: Promise<{ version: string }>;
}>;

export function generateStaticParams() {
  return PUBLISHED_VERSION_KEYS.map((version) => ({ version }));
}

export async function GET(
  _request: Request,
  context: GallerySearchIndexRouteContext,
) {
  const { version } = await context.params;
  const resource = await getGallerySearchIndexResource(version);
  return createWikiCatalogProjectionResponse(resource);
}

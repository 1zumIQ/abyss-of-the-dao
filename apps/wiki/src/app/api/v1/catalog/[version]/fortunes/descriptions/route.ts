import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';

import { createWikiCatalogProjectionResponse } from '@/shared/catalog/projection-resource';
import { getFortuneDescriptionsResource } from '@/features/fortune/data';
import { requirePublishedVersion } from '@/platform/catalog';

export const dynamic = 'force-static';
// Versions are a compiled domain. Route handlers do not enforce it, so the
// handler applies the version rule itself; its thrown 404 is never stored.
export const dynamicParams = false;
// Catalog content: refreshed on catalog change, see "Page refresh" in
// docs/architecture/wiki-datasets-and-workshop-publishing.md.
export const revalidate = 31_536_000;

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
  const version = await requirePublishedVersion((await context.params).version);
  const resource = await getFortuneDescriptionsResource(version);
  return createWikiCatalogProjectionResponse(resource);
}

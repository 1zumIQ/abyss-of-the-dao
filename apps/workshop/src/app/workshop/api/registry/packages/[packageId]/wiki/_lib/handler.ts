import 'server-only';

import { WIKI_CURRENT_POINTER_CACHE_TTL_SECONDS } from '@daoyuan/content/wiki-dataset';
import { packageIdSchemaV1 } from '@daoyuan/domain/resolution/contracts';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  wikiPackagePublicationEnvelopeSchemaV1,
  wikiPackagePublicationApiPath,
  type WikiPackagePublication,
} from '@/app/workshop/_lib/wiki-package-publication';
import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from '@/app/workshop/api/registry/_lib/http';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';

/**
 * The Wiki reads the catalog pointer through this KV cache, so a shared copy
 * of this answer is no staler than the Wiki's own pages.
 */
const WIKI_PACKAGE_PUBLICATION_SHARED_MAX_AGE_SECONDS = WIKI_CURRENT_POINTER_CACHE_TTL_SECONDS;

type DynamicParameters = Readonly<Record<string, string>>;

export function createWikiPackagePublicationHttpHandler(options: Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  /** Null when the Wiki does not list the package's Dataset. */
  readPublished: (packageId: string) => Promise<Readonly<{
    entries: readonly WikiPackagePublication['entries'][number][];
  }> | null>;
}>) {
  return async function getWikiPackagePublication(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    if (options.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    let rawParams: DynamicParameters;
    try {
      rawParams = await params;
    } catch {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    const packageId = packageIdSchemaV1.safeParse(rawParams.packageId);
    if (!packageId.success) return workshopRegistryHttpError('NOT_FOUND');
    const url = new URL(request.url);
    if (
      request.method !== 'GET'
      || url.pathname !== wikiPackagePublicationApiPath(packageId.data)
      || url.search !== ''
      || url.hash !== ''
    ) return workshopRegistryHttpError('INVALID_REQUEST');
    try {
      const published = await options.readPublished(packageId.data);
      return workshopBrowserJsonResponse(
        wikiPackagePublicationEnvelopeSchemaV1,
        {
          schemaVersion: 1,
          data: { packageId: packageId.data, published: published !== null, entries: [...published?.entries ?? []] },
        },
        {
          status: 200,
          headers: {
            'Cache-Control': 'public, max-age=0, must-revalidate',
            ...createWorkshopProviderCacheHeaders(
              `public, s-maxage=${WIKI_PACKAGE_PUBLICATION_SHARED_MAX_AGE_SECONDS}`,
            ),
          },
        },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'get_wiki_package_publication',
        projectWorkshopRegistryHttpError,
        request,
      );
    }
  };
}

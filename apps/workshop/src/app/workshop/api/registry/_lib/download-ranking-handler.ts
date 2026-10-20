import 'server-only';

import {
  downloadRankingPageEnvelopeSchemaV1,
  packageDownloadCountEnvelopeSchemaV1,
  packageDownloadCountsEnvelopeSchemaV1,
  registryDownloadRankingsApiPath,
  registryPackageDownloadCountApiPath,
  registryPackageDownloadCountsApiPath,
  registryPackageDownloadCountsApiUrl,
} from '@/modules/registry/domain';
import type {
  DownloadRankingService,
  DownloadRankingSnapshotRead,
} from '@/modules/registry/server/download-rankings';
import { packageIdSchemaV1 } from '@/modules/resolution/domain/contracts';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';

import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;

function canonicalPositiveInteger(
  value: string | null,
  maximum: number,
): number | null {
  if (value === null || !/^[1-9]\d*$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= maximum ? parsed : null;
}

export function parseDownloadRankingPageRequest(
  request: Request,
): Readonly<{ pageNumber: number; pageSize: number }> | null {
  try {
    const url = new URL(request.url);
    if (
      url.pathname !== registryDownloadRankingsApiPath
      || url.hash !== ''
    ) return null;
    const keys = [...url.searchParams.keys()].sort();
    if (
      keys.length !== 2
      || keys[0] !== 'pn'
      || keys[1] !== 'ps'
      || url.searchParams.getAll('ps').length !== 1
      || url.searchParams.getAll('pn').length !== 1
    ) return null;
    const pageSize = canonicalPositiveInteger(url.searchParams.get('ps'), 100);
    const pageNumber = canonicalPositiveInteger(
      url.searchParams.get('pn'),
      Number.MAX_SAFE_INTEGER,
    );
    if (
      pageSize === null
      || pageNumber === null
      || (pageNumber - 1) > Math.floor(Number.MAX_SAFE_INTEGER / pageSize)
    ) return null;
    return Object.freeze({ pageNumber, pageSize });
  } catch {
    return null;
  }
}

function publicCacheHeaders(cache: DownloadRankingSnapshotRead): Headers {
  const headers = new Headers({
    'Cache-Control': cache.sharedMaxAgeSeconds > 0
      ? 'public, max-age=0, must-revalidate'
      : 'no-store',
    ...createWorkshopProviderCacheHeaders(
      cache.sharedMaxAgeSeconds > 0
        ? `public, s-maxage=${cache.sharedMaxAgeSeconds}`
        : 'no-store',
      cache.cacheTag,
    ),
    'X-Daoyuan-Authority-Age': String(cache.authorityAgeSeconds),
    'X-Daoyuan-Authority-As-Of': cache.snapshot.asOf,
  });
  return headers;
}

function acceptsReadMethod(request: Request): request is Request & {
  method: 'GET' | 'HEAD';
} {
  return (request.method === 'GET' || request.method === 'HEAD')
    && request.body === null
    && !request.headers.has('content-length')
    && !request.headers.has('transfer-encoding');
}

export function createDownloadRankingHttpHandlers(options: Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  service: DownloadRankingService;
}>) {
  async function rankings(request: Request): Promise<Response> {
    if (options.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    if (!acceptsReadMethod(request)) return workshopRegistryHttpError('INVALID_REQUEST');
    const query = parseDownloadRankingPageRequest(request);
    if (!query) return workshopRegistryHttpError('INVALID_REQUEST');
    try {
      const read = await options.service.readPage(query);
      const headers = publicCacheHeaders(read.cache);
      if (request.method === 'HEAD') {
        headers.set('Content-Length', '0');
        return new Response(null, { status: 200, headers });
      }
      return workshopBrowserJsonResponse(
        downloadRankingPageEnvelopeSchemaV1,
        { schemaVersion: 1, data: read.data },
        { status: 200, headers },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'get_download_rankings',
        projectWorkshopRegistryHttpError,
        request,
      );
    }
  }

  async function packageCount(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    if (options.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    if (!acceptsReadMethod(request)) return workshopRegistryHttpError('INVALID_REQUEST');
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
      url.pathname !== registryPackageDownloadCountApiPath(packageId.data)
      || url.search !== ''
      || url.hash !== ''
    ) return workshopRegistryHttpError('INVALID_REQUEST');
    try {
      const read = await options.service.readPackage(packageId.data);
      const headers = publicCacheHeaders(read.cache);
      if (request.method === 'HEAD') {
        headers.set('Content-Length', '0');
        return new Response(null, { status: 200, headers });
      }
      return workshopBrowserJsonResponse(
        packageDownloadCountEnvelopeSchemaV1,
        { schemaVersion: 1, data: read.data },
        { status: 200, headers },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'get_package_count',
        projectWorkshopRegistryHttpError,
        request,
      );
    }
  }

  async function packageCounts(request: Request): Promise<Response> {
    if (options.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    if (!acceptsReadMethod(request)) return workshopRegistryHttpError('INVALID_REQUEST');
    let url: URL;
    try {
      url = new URL(request.url);
    } catch {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }
    const keys = [...url.searchParams.keys()];
    const packageIds = url.searchParams.getAll('packageId');
    let canonicalUrl: string;
    try {
      canonicalUrl = registryPackageDownloadCountsApiUrl(packageIds);
    } catch {
      return workshopRegistryHttpError('INVALID_REQUEST');
    }
    if (
      url.pathname !== registryPackageDownloadCountsApiPath
      || url.hash !== ''
      || keys.length !== packageIds.length
      || keys.some((key) => key !== 'packageId')
      || `${url.pathname}${url.search}` !== canonicalUrl
    ) return workshopRegistryHttpError('INVALID_REQUEST');

    try {
      const read = await options.service.readPackages(packageIds);
      const headers = publicCacheHeaders(read.cache);
      if (request.method === 'HEAD') {
        headers.set('Content-Length', '0');
        return new Response(null, { status: 200, headers });
      }
      return workshopBrowserJsonResponse(
        packageDownloadCountsEnvelopeSchemaV1,
        { schemaVersion: 1, data: read.data },
        { status: 200, headers },
      );
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'get_package_counts',
        projectWorkshopRegistryHttpError,
        request,
      );
    }
  }

  return Object.freeze({ rankings, packageCount, packageCounts });
}

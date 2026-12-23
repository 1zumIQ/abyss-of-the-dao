import 'server-only';

import {
  DownloadRankingMaxPageSize,
  downloadRankingPageCodec,
  packageDownloadCountCodec,
  packageDownloadCountsCodec,
  registryDownloadRankingsApiPath,
  registryPackageDownloadCountApiPath,
  registryPackageDownloadCountsApiPath,
  registryPackageDownloadCountsApiUrl,
} from '@daoyuan/registry/domain';
import type {
  DownloadRankingService,
  DownloadRankingSnapshotRead,
} from '@daoyuan/registry/server/download-rankings';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { statsJsonResponse } from '@daoyuan/cache/stats-response';
import { encodeValidatedWorkshopBrowserJson } from '@daoyuan/workshop-client/server/browser-json';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';

import {
  projectWorkshopRegistryHttpError,
  workshopRegistryHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type DynamicParameters = Readonly<Record<string, string>>;

function canonicalPositiveInteger(
  value: string | null,
  maximum: number,
): number | null {
  if (value === null || !/^[1-9]\d*$/u.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed <= maximum ? parsed : null;
}

function parseDownloadRankingPageRequest(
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
    const pageSize = canonicalPositiveInteger(url.searchParams.get('ps'), DownloadRankingMaxPageSize);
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
    ...createWorkshopProviderCacheHeaders('no-store'),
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
  function admit(request: Request): Response | null {
    if (!isWorkshopZoneEnabled(options.environment)) {
      return workshopRegistryHttpError('NOT_FOUND');
    }
    return acceptsReadMethod(request) ? null : workshopRegistryHttpError('INVALID_REQUEST');
  }

  function respond<Data>(
    request: Request,
    operation: string,
    { schemaVersion }: Readonly<{ schemaVersion: number }>,
    read: () => Promise<Readonly<{ data: Data; cache: DownloadRankingSnapshotRead }>>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      return yield* portStep(() => respondWorkshopRoute('registry', Effect.gen(function* () {
        const { data, cache } = yield* portStep(() => read());
        const headers = publicCacheHeaders(cache);
        const { json } = encodeValidatedWorkshopBrowserJson({ schemaVersion, data });
        return statsJsonResponse(request, json, headers, request.method === 'HEAD');
      }), {
        request,
        subsystem: 'registry',
        operation,
        project: projectWorkshopRegistryHttpError,
      }));
    }));
  }

  function rankings(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const rejected = admit(request);
      if (rejected) return rejected;
      const query = parseDownloadRankingPageRequest(request);
      if (!query) return workshopRegistryHttpError('INVALID_REQUEST');
      return yield* portStep(() => respond(
        request,
        'get_download_rankings',
        downloadRankingPageCodec,
        () => options.service.readPage(query),
      ));
    }));
  }

  function packageCount(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const rejected = admit(request);
      if (rejected) return rejected;
      const rawParams = yield* portStep(() => params).pipe(
        // Unreadable route parameters answer like unknown ones: the package is not found.
        Effect.orElseSucceed(() => null),
      );
      if (rawParams === null) return workshopRegistryHttpError('NOT_FOUND');
      const packageId = packageIdSchemaV1.safeParse(rawParams.packageId);
      if (!packageId.success) return workshopRegistryHttpError('NOT_FOUND');
      const url = new URL(request.url);
      if (
        url.pathname !== registryPackageDownloadCountApiPath(packageId.data)
        || url.search !== ''
        || url.hash !== ''
      ) return workshopRegistryHttpError('INVALID_REQUEST');
      return yield* portStep(() => respond(
        request,
        'get_package_count',
        packageDownloadCountCodec,
        () => options.service.readPackage(packageId.data),
      ));
    }));
  }

  function packageCounts(request: Request): Promise<Response> {
    return runPromise(Effect.gen(function* () {
      const rejected = admit(request);
      if (rejected) return rejected;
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
      return yield* portStep(() => respond(
        request,
        'get_package_counts',
        packageDownloadCountsCodec,
        () => options.service.readPackages(packageIds),
      ));
    }));
  }

  return Object.freeze({ rankings, packageCount, packageCounts });
}

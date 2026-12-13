import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { openingDirectoryHttpErrorCodec, type OpeningDirectoryErrorCode } from '@daoyuan/domain/opening/bridge';

import { authorizeConsumerPreview, type ConsumerPreviewAuthorizer } from './consumer-preview-access';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { readWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { mapAndReportWorkshopHttpFailure, withWorkshopFailureId } from '@daoyuan/workshop-observability/server/reporter';
import { publicRegistryReadHeaders } from './public-cache-policy';
import { getWorkshopMaterializedRegistryRuntime } from './materialized-runtime';
import {
  createMaterializedOpeningDirectoryReader,
  MaterializedOpeningDirectoryReadError,
  type MaterializedOpeningDirectoryReader,
} from '@daoyuan/registry/server/materialized/opening-directory';

const privateHeaders = () => ({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  ...createWorkshopProviderCacheHeaders('no-store'),
});

function errorResponse(code: OpeningDirectoryErrorCode, status: number, request: Request): Response {
  return request.method === 'HEAD' ? new Response(null, { status, headers: privateHeaders() })
    : Response.json(openingDirectoryHttpErrorCodec.encode({ code }), { status, headers: privateHeaders() });
}

let loadDirectory: MaterializedOpeningDirectoryReader | undefined;
function loadRuntimeDirectory(): Promise<string> {
  if (!loadDirectory) {
    const runtime = getWorkshopMaterializedRegistryRuntime();
    loadDirectory = createMaterializedOpeningDirectoryReader({
      loadSnapshot: runtime.loadSnapshot,
      fetchBytes: runtime.fetchOpeningDirectoryBytes,
    });
  }
  return loadDirectory();
}

/** Production reads only published public bytes; Preview retains its access gate. */
export function createWorkshopOpeningDirectoryHttpHandler(dependencies: Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  authorize?: ConsumerPreviewAuthorizer;
  loadDirectory?: MaterializedOpeningDirectoryReader;
}> = {}) {
  return (request: Request): Promise<Response> => runPromise(Effect.gen(function* () {
    const environment = dependencies.environment ?? process.env;
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return errorResponse('unavailable', 404, request);
    }
    const url = new URL(request.url);
    if (url.pathname !== '/workshop/api/registry/opening-directory' || url.search || url.hash) {
      return errorResponse('unavailable', 400, request);
    }
    const { method } = request;
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { ...privateHeaders(), Allow: 'GET, HEAD' } });
    }
    return yield* Effect.gen(function* () {
      const publishedPublicRead = readWorkshopRuntimeEnvironment(environment) === 'production';
      const access = publishedPublicRead ? { kind: 'allowed' as const } : yield* portStep(() => (dependencies.authorize ?? authorizeConsumerPreview)(request, { method, canonicalPath: url.pathname }, environment));
      if (access.kind === 'limited') {
        const response = errorResponse('unavailable', 429, request);
        response.headers.set('Retry-After', String(access.retryAfterSeconds));
        return response;
      }
      if (access.kind === 'unauthenticated') return errorResponse('unauthenticated', 401, request);
      if (access.kind === 'denied') return errorResponse('forbidden', 403, request);
      // The access check already reported this failure; reuse its identity.
      if (access.kind === 'unavailable') return withWorkshopFailureId(errorResponse('unavailable', 503, request), access.failureId);
      const canonicalJson = yield* portStep(() => (dependencies.loadDirectory ?? loadRuntimeDirectory)());
      return new Response(request.method === 'HEAD' ? null : canonicalJson, { status: 200, headers: publishedPublicRead
        ? { ...publicRegistryReadHeaders(environment, [{ kind: 'opening-directory' }]), 'Content-Type': 'application/json; charset=utf-8' }
        : privateHeaders() });
    }).pipe(
      // Any failure of the read, thrown or raised, is reported and answers 503.
      Effect.catchDefect(Effect.fail),
      Effect.catch((error) => Effect.sync(() => {
        const code = error instanceof MaterializedOpeningDirectoryReadError ? error.code : 'unavailable';
        return mapAndReportWorkshopHttpFailure(error, 'registry', 'read_opening_directory', () => ({
          response: errorResponse(code, 503, request), status: 503, code,
        }), request);
      })),
    );
  }));
}

export const readWorkshopOpeningDirectoryHttp = createWorkshopOpeningDirectoryHttpHandler();

import 'server-only';

import { openingDirectoryHttpErrorCodec, type OpeningDirectoryErrorCode } from '@daoyuan/catalog/opening/bridge';

import { readWorkshopAccess } from '@/modules/access/server/policy';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { getWorkshopMaterializedRegistryRuntime } from './materialized-read-runtime';
import {
  createMaterializedOpeningDirectoryReader,
  MaterializedOpeningDirectoryReadError,
  type MaterializedOpeningDirectoryReader,
} from './materialized-opening-directory';

const privateHeaders = () => ({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  ...createWorkshopProviderCacheHeaders('no-store'),
});

function errorResponse(code: OpeningDirectoryErrorCode, status: number): Response {
  return Response.json(openingDirectoryHttpErrorCodec.encode({ code }), { status, headers: privateHeaders() });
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

/** The API enforces access itself; an upstream proxy rewrite is not authorization. */
export function createWorkshopOpeningDirectoryHttpHandler(dependencies: Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  readAccess?: typeof readWorkshopAccess;
  loadDirectory?: MaterializedOpeningDirectoryReader;
}> = {}) {
  return async (request: Request): Promise<Response> => {
    const environment = dependencies.environment ?? process.env;
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return errorResponse('unavailable', 404);
    }
    try {
      const access = await (dependencies.readAccess ?? readWorkshopAccess)(request, environment);
      if (access.kind === 'unauthenticated') return errorResponse('unauthenticated', 401);
      if (access.kind === 'denied') return errorResponse('forbidden', 403);
      if (access.kind !== 'allowed') return errorResponse('unavailable', 503);
      const canonicalJson = await (dependencies.loadDirectory ?? loadRuntimeDirectory)();
      return new Response(canonicalJson, { status: 200, headers: privateHeaders() });
    } catch (error) {
      return errorResponse(
        error instanceof MaterializedOpeningDirectoryReadError ? error.code : 'unavailable',
        503,
      );
    }
  };
}

export const readWorkshopOpeningDirectoryHttp = createWorkshopOpeningDirectoryHttpHandler();

import 'server-only';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { openingDirectoryHttpErrorCodec, type OpeningDirectoryErrorCode } from '@daoyuan/domain/opening/bridge';

import {
  admitPublishedRead,
  authorizeConsumerPreview,
  privateConsumerReadHeaders,
  type ConsumerPreviewAuthorizer,
} from './consumer-preview-access';
import { registryOpeningDirectoryApiPath } from '@daoyuan/registry/domain/routes';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { publicRegistryReadHeaders } from './public-cache-policy';
import { getWorkshopMaterializedRegistryRuntime } from './materialized-runtime';
import {
  createMaterializedOpeningDirectoryReader,
  MaterializedOpeningDirectoryReadError,
  type MaterializedOpeningDirectoryReader,
} from '@daoyuan/registry/server/materialized/opening-directory';

const privateHeaders = () => ({
  'Content-Type': 'application/json; charset=utf-8',
  ...privateConsumerReadHeaders(),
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
    if (!isWorkshopZoneEnabled(environment)) {
      return errorResponse('unavailable', 404, request);
    }
    const url = new URL(request.url);
    if (url.pathname !== registryOpeningDirectoryApiPath || url.search || url.hash) {
      return errorResponse('unavailable', 400, request);
    }
    const { method } = request;
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { ...privateHeaders(), Allow: 'GET, HEAD' } });
    }
    return yield* Effect.gen(function* () {
      const admission = yield* admitPublishedRead(
        request, { method, canonicalPath: url.pathname }, environment, dependencies.authorize ?? authorizeConsumerPreview,
        (code, status) => errorResponse(code, status, request),
      );
      if (admission instanceof Response) return admission;
      const canonicalJson = yield* portStep(() => (dependencies.loadDirectory ?? loadRuntimeDirectory)());
      return new Response(request.method === 'HEAD' ? null : canonicalJson, { status: 200, headers: admission.publicRead
        ? { ...publicRegistryReadHeaders(environment, [{ kind: 'opening-directory' }]), 'Content-Type': 'application/json; charset=utf-8' }
        : privateHeaders() });
    }).pipe(
      // Any failure of the read, thrown or raised, is reported and answers 503.
      failWithRecordedDefects,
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

import 'server-only';

import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { decodeWorkshopPreviewRouteParams, workshopEntryPreviewApiPath, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';
import {
  admitPublishedRead,
  authorizeConsumerPreview,
  privateConsumerReadHeaders,
  type ConsumerPreviewAuthorizer,
} from './consumer-preview-access';
import { loadWorkshopModalEntry } from './materialized-runtime';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { publicRegistryReadHeaders } from './public-cache-policy';

export function createWorkshopEntryPreviewHttpHandler(dependencies: Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  authorize?: ConsumerPreviewAuthorizer;
  loadEntry?: typeof loadWorkshopModalEntry;
}> = {}) {
  return (request: Request, params: WorkshopModalEntryRouteParams): Promise<Response> => runPromise(Effect.gen(function* () {
    const environment = dependencies.environment ?? process.env;
    const empty = (status: number) => new Response(null, { status, headers: privateConsumerReadHeaders() });
    if (!isWorkshopZoneEnabled(environment)) return empty(404);
    const { method } = request;
    if (method !== 'GET' && method !== 'HEAD') return empty(405);
    const identity = decodeWorkshopPreviewRouteParams(params);
    if (!identity) return empty(400);
    const canonicalPath = workshopEntryPreviewApiPath(identity);
    const url = new URL(request.url);
    if (url.pathname !== canonicalPath || url.search || url.hash) return empty(400);
    return yield* Effect.gen(function* () {
      const admission = yield* admitPublishedRead(
        request, { method, canonicalPath }, environment, dependencies.authorize ?? authorizeConsumerPreview,
        (_code, status) => empty(status),
      );
      if (admission instanceof Response) return admission;
      const entry = yield* portStep(() => (dependencies.loadEntry ?? loadWorkshopModalEntry)(identity));
      if (!entry) return empty(404);
      // Only current, available public Registry/ReleaseDocument bytes reach this
      // projection. Draft/review content and artifact download grants are separate.
      const responseHeaders = admission.publicRead ? publicRegistryReadHeaders(environment, [
        { kind: 'package', packageId: identity.packageId },
        { kind: 'release-availability', packageId: identity.packageId, version: identity.version },
      ]) : privateConsumerReadHeaders();
      // The modal projection encodes its asset through the validating codec.
      return request.method === 'HEAD'
        ? new Response(null, { headers: responseHeaders })
        : workshopValidatedBrowserJsonResponse(entry.asset, { headers: responseHeaders });
    }).pipe(
      // Any failure of the access check or the read, thrown or raised, is reported once and answers an empty 503.
      failWithRecordedDefects,
      Effect.catch((error) => Effect.sync(() => mapAndReportWorkshopHttpFailure(
        error, 'registry', 'read_entry_preview', () => ({ response: empty(503), status: 503 }), request,
      ))),
    );
  }));
}

export const readWorkshopEntryPreviewHttp = createWorkshopEntryPreviewHttpHandler();

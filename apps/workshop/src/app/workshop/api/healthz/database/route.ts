import * as Effect from 'effect/Effect';

import { onDatabase } from '@daoyuan/effect-kit/ports';
import { readWorkshopSchemaColumns, workshopSchemaColumnsCodec } from '@daoyuan/database/workshop/schema-columns';
import { hasNoQueryParameters } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import { WORKSHOP_API_NO_STORE_HEADERS } from '@/app/workshop/api/_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import { withWorkshopDb } from '@/platform/database';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function emptyResponse(status: 400 | 404 | 503): Response {
  return new Response(null, { status, headers: WORKSHOP_API_NO_STORE_HEADERS });
}

/**
 * The columns this deployment's database has, for the next version's
 * deployment gate. The answer is public: it names only what the public
 * repository's migrations declare.
 */
export function GET(request: Request): Response | Promise<Response> {
  if (!isWorkshopZoneEnabled(process.env)) return emptyResponse(404);
  if (!hasNoQueryParameters(request)) return emptyResponse(400);
  return respondWorkshopRoute('monitoring', onDatabase(withWorkshopDb, readWorkshopSchemaColumns).pipe(Effect.map((columns) => workshopBrowserJsonResponse(
    workshopSchemaColumnsCodec.currentSchema,
    workshopSchemaColumnsCodec.encode(columns),
    { headers: WORKSHOP_API_NO_STORE_HEADERS },
  ))), {
    request,
    subsystem: 'monitoring',
    operation: 'read_database_columns',
    project: () => emptyResponse(503),
  });
}

import 'server-only';

import { WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION } from '@daoyuan/publication/domain/browser-transport';
import {
  listWorkshopPublicationOperations,
  readWorkshopPublicationStatus,
} from '@daoyuan/review/server/publication-read-operations';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { workshopValidatedBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

import { readAsActor } from '../../_lib/read-route';
import { parseWorkshopPublicationOperationsQuery } from './query';
import {
  projectWorkshopPublicationHttpError,
  publicationActorDenials,
  publicationParametersSchema,
  workshopPublicationHttpError,
} from './http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { hasNoQueryParameters, hasNoRequestBody } from '@daoyuan/http/request-body';
import { isWorkshopZoneEnabled } from '@daoyuan/schema/workshop-runtime-environment';

type DynamicParameters = Readonly<Record<string, string>>;

function disabled(): Response | null {
  return isWorkshopZoneEnabled(process.env)
    ? null
    : workshopPublicationHttpError('NOT_FOUND');
}

export function getWorkshopPublicationStatusHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const parameters = yield* readWorkshopRouteParameters(params, publicationParametersSchema);
    if (!parameters) return workshopPublicationHttpError('NOT_FOUND');
    if (
      request.method !== 'GET'
      || !hasNoQueryParameters(request)
      || !hasNoRequestBody(request)
    ) {
      return workshopPublicationHttpError('INVALID_REQUEST');
    }
    return yield* portStep(() => respondWorkshopRoute('publication', Effect.gen(function* () {
      const status = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        readWorkshopPublicationStatus(actor, transaction, parameters.releasePublicationId)
      ), publicationActorDenials));
      return workshopValidatedBrowserJsonResponse({
        schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
        data: status,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    }), {
      request,
      subsystem: 'publication',
      operation: 'get_publication_status',
      project: (caught) => ({
        ...projectWorkshopPublicationHttpError(caught),
        workItemId: parameters.releasePublicationId,
      }),
    }));
  }));
}

export function listWorkshopPublicationOperationsHttpHandler(
  request: Request,
): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const query = parseWorkshopPublicationOperationsQuery(request);
    if (request.method !== 'GET' || !hasNoRequestBody(request) || !query) {
      return workshopPublicationHttpError('INVALID_REQUEST');
    }
    return yield* portStep(() => respondWorkshopRoute('publication', Effect.gen(function* () {
      const operations = yield* portStep(() => readAsActor(request, (actor, transaction) => (
        listWorkshopPublicationOperations(actor, transaction, query)
      ), publicationActorDenials));
      return workshopValidatedBrowserJsonResponse({
        schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
        data: operations,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    }), {
      request,
      subsystem: 'publication',
      operation: 'list_publication_operations',
      project: projectWorkshopPublicationHttpError,
    }));
  }));
}

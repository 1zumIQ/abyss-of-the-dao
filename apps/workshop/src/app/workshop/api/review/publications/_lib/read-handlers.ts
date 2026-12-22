import 'server-only';

import { rejectMissingWorkshopActor } from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  workshopReadOnlyRequestIdentity,
} from '@/app/workshop/_lib/read-only-request-identity';
import {
  workshopPublicationStatusResponseSchemaV1,
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
} from '@daoyuan/publication/domain/browser-transport';
import { reviewPublicationTasksResponseSchemaV1 } from '@daoyuan/review/domain';
import {
  listWorkshopPublicationOperations,
  readWorkshopPublicationStatus,
} from '@/platform/review/publication-reads';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';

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

/** The actor a publication read needs; a request without one is refused as the identity owner decides. */
const readPublicationActor = Effect.fn('workshop.api.read-publication-actor')(function* (request: Request) {
  const actor = yield* portStep(() => workshopReadOnlyRequestIdentity.readActor(request, process.env));
  return actor ?? (yield* portStep(() => (
    rejectMissingWorkshopActor(request, publicationActorDenials, process.env)
  )));
});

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
      const actor = yield* readPublicationActor(request);
      const status = yield* portStep(() => readWorkshopPublicationStatus(
        actor,
        parameters.releasePublicationId,
      ));
      return workshopBrowserJsonResponse(workshopPublicationStatusResponseSchemaV1, {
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
      const actor = yield* readPublicationActor(request);
      const operations = yield* portStep(() => listWorkshopPublicationOperations(actor, query));
      return workshopBrowserJsonResponse(reviewPublicationTasksResponseSchemaV1, {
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

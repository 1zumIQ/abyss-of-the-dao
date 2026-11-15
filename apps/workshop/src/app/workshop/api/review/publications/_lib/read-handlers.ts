import 'server-only';

import { z } from 'zod';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import {
  workshopReadOnlyRequestIdentity,
} from '@/app/workshop/_lib/read-only-request-identity';
import {
  getWorkshopPublicationStatusCommandSchemaV1,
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
  hasNoQueryParameters,
  hasNoRequestBody,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import { parseWorkshopPublicationOperationsQuery } from './query';
import {
  projectWorkshopPublicationHttpError,
  workshopPublicationHttpError,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;

const publicationParametersSchema = z.strictObject({
  releasePublicationId: getWorkshopPublicationStatusCommandSchemaV1
    .shape.data.shape.releasePublicationId,
});

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop publication review',
  );
}

function disabled(): Response | null {
  return process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'
    ? null
    : workshopPublicationHttpError('NOT_FOUND');
}

export async function getWorkshopPublicationStatusHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  const unavailable = disabled();
  if (unavailable) return unavailable;
  const parameters = await readWorkshopRouteParameters(params, publicationParametersSchema);
  if (!parameters) return workshopPublicationHttpError('NOT_FOUND');
  if (
    request.method !== 'GET'
    || !hasNoQueryParameters(request)
    || !hasNoRequestBody(request)
  ) {
    return workshopPublicationHttpError('INVALID_REQUEST');
  }
  try {
    const actor = await workshopReadOnlyRequestIdentity.readActor(request, process.env);
    if (!actor) throw authenticationRequired();
    const status = await readWorkshopPublicationStatus(
      actor,
      parameters.releasePublicationId,
    );
    return workshopBrowserJsonResponse(workshopPublicationStatusResponseSchemaV1, {
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: status,
    }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'publication',
      'get_publication_status',
      (caught) => ({
        ...projectWorkshopPublicationHttpError(caught),
        workItemId: parameters.releasePublicationId,
      }),
      request,
    );
  }
}

export async function listWorkshopPublicationOperationsHttpHandler(
  request: Request,
): Promise<Response> {
  const unavailable = disabled();
  if (unavailable) return unavailable;
  const query = parseWorkshopPublicationOperationsQuery(request);
  if (request.method !== 'GET' || !hasNoRequestBody(request) || !query) {
    return workshopPublicationHttpError('INVALID_REQUEST');
  }
  try {
    const actor = await workshopReadOnlyRequestIdentity.readActor(request, process.env);
    if (!actor) throw authenticationRequired();
    const operations = await listWorkshopPublicationOperations(actor, query);
    return workshopBrowserJsonResponse(reviewPublicationTasksResponseSchemaV1, {
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: operations,
    }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'publication',
      'list_publication_operations',
      projectWorkshopPublicationHttpError,
      request,
    );
  }
}

import 'server-only';

import { z } from 'zod';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  workshopReadOnlyRequestIdentity,
} from '@/modules/identity/server/read-only-request-identity';
import {
  getWorkshopPublicationStatusCommandSchemaV1,
  workshopPublicationOperationsResponseSchema,
  workshopPublicationStatusResponseSchemaV1,
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
} from '@/modules/publication/domain/browser-transport';
import {
  listWorkshopPublicationOperations,
  readWorkshopPublicationStatus,
} from '@/modules/review/server/publication-read-operations';
import { hasNoQueryParameters } from '@/app/workshop/api/_lib/http';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import { parseWorkshopPublicationOperationsQuery } from './query';
import {
  WORKSHOP_PUBLICATION_NO_STORE_HEADERS,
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

function hasNoRequestBody(request: Request): boolean {
  if (request.body !== null || request.headers.has('transfer-encoding')) return false;
  const contentLength = request.headers.get('content-length');
  return contentLength === null || /^\s*0\s*$/u.test(contentLength);
}

async function readPublicationParameters(
  params: Promise<DynamicParameters>,
): Promise<z.infer<typeof publicationParametersSchema> | null> {
  try {
    const parsed = publicationParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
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
  const parameters = await readPublicationParameters(params);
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
    }, { headers: WORKSHOP_PUBLICATION_NO_STORE_HEADERS });
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'publication',
      'get_publication_status',
      projectWorkshopPublicationHttpError,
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
    return workshopBrowserJsonResponse(workshopPublicationOperationsResponseSchema, {
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: operations,
    }, { headers: WORKSHOP_PUBLICATION_NO_STORE_HEADERS });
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

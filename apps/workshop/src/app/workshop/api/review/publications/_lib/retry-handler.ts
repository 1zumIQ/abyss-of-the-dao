import 'server-only';

import { z } from 'zod';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import {
  evaluateWorkshopBrowserMutation,
  reportWorkshopBrowserMutationConfigurationFailure,
} from '@/app/workshop/api/_lib/browser-mutation';
import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import {
  getWorkshopPublicationStatusCommandSchemaV1,
  retryWorkshopPublicationCommandSchemaV1,
  workshopPublicationRetryResponseSchemaV1,
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
} from '@/modules/publication/domain/browser-transport';
import {
  retryWorkshopPublication,
  workshopPublicationRetryRequestSchema,
} from '@/modules/review/server/publication-retry-operation';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@/platform/mutation-outcome';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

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
const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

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

export async function workshopPublicationRetryHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopPublicationHttpError('NOT_FOUND');
  }
  const boundary = evaluateWorkshopBrowserMutation(request, process.env);
  if (!boundary.ok) {
    return boundary.reason === 'CONFIGURATION_INVALID'
      ? reportWorkshopBrowserMutationConfigurationFailure(
        request, workshopPublicationHttpError('SERVICE_UNAVAILABLE'), 'publication', 'retry_publication',
      )
      : workshopPublicationHttpError('FORBIDDEN');
  }
  const parameters = await readPublicationParameters(params);
  if (!parameters) return workshopPublicationHttpError('NOT_FOUND');
  if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
    return workshopPublicationHttpError('INVALID_REQUEST');
  }
  const body = await parseWorkshopJson(request, retryWorkshopPublicationCommandSchemaV1);
  if (!body.ok) return workshopPublicationHttpError(body.code, body.status);
  const command = workshopPublicationRetryRequestSchema.parse({
    releasePublicationId: parameters.releasePublicationId,
    ...body.value.data,
  });
  try {
    const result = await retryWorkshopPublication(
      requestIdentity,
      request,
      command,
      process.env,
    );
    try {
      return workshopBrowserJsonResponse(workshopPublicationRetryResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
        data: result,
      }, {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_PUBLICATION_NO_STORE_HEADERS,
      });
    } catch (error) {
      throw new WorkshopMutationOutcomeUnknownError(error);
    }
  } catch (error) {
    return mapAndReportWorkshopHttpFailure(
      error,
      'publication',
      'retry_publication',
      projectWorkshopPublicationHttpError,
      request,
    );
  }
}

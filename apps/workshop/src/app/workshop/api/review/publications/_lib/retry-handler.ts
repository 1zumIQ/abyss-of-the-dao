import 'server-only';

import { z } from 'zod';
import {
  createWorkshopRegistryBackedRequestIdentity,
} from '@/app/workshop/_lib/request-identity-runtime';
import { rejectWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
  readWorkshopRouteParameters,
} from '@/app/workshop/api/_lib/http';
import {
  getWorkshopPublicationStatusCommandSchemaV1,
  retryWorkshopPublicationCommandSchemaV1,
  workshopPublicationRetryResponseSchemaV1,
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
} from '@daoyuan/publication/domain/browser-transport';
import {
  retryWorkshopPublication,
  workshopPublicationRetryRequestSchema,
} from '@daoyuan/publication/server/manual-retry';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  projectWorkshopPublicationHttpError,
  workshopPublicationHttpError,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;

const publicationParametersSchema = z.strictObject({
  releasePublicationId: getWorkshopPublicationStatusCommandSchemaV1
    .shape.data.shape.releasePublicationId,
});
const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export async function workshopPublicationRetryHttpHandler(
  request: Request,
  params: Promise<DynamicParameters>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return workshopPublicationHttpError('NOT_FOUND');
  }
  const rejected = rejectWorkshopBrowserMutation(
    request, process.env, 'publication', 'retry_publication', workshopPublicationHttpError,
  );
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, publicationParametersSchema);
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
      startCommittedPublicationWorkflow,
    );
    try {
      return workshopBrowserJsonResponse(workshopPublicationRetryResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
        data: result,
      }, {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_API_NO_STORE_HEADERS,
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

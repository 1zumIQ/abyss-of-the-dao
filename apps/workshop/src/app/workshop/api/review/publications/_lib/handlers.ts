import 'server-only';

import { z } from 'zod';

import {
  hasNoQueryParameters,
  parseWorkshopJson,
} from '@/app/workshop/api/_lib/http';
import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';

import {
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  getWorkshopPublicationStatusCommandSchemaV1,
  retryWorkshopPublicationCommandSchemaV1,
  workshopPublicationRetryMutationSchemaV1,
  workshopPublicationStatusResponseSchemaV1,
  type GetWorkshopPublicationStatusInputV1,
  type RetryWorkshopPublicationInputV1,
  type WorkshopPublicationStatusDataV1,
} from './contracts';
import {
  WORKSHOP_PUBLICATION_NO_STORE_HEADERS,
  mapWorkshopPublicationHttpError,
  workshopPublicationHttpError,
} from './http';

type DynamicParameters = Readonly<Record<string, string>>;
type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

const publicationParametersSchema = z.strictObject({
  releasePublicationId: getWorkshopPublicationStatusCommandSchemaV1
    .shape.data.shape.releasePublicationId,
});

export type WorkshopPublicationRouteService = Readonly<{
  getPublicationStatus: (
    request: Request,
    input: GetWorkshopPublicationStatusInputV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopPublicationStatusDataV1>;
  retryPublication: (
    request: Request,
    input: RetryWorkshopPublicationInputV1,
    environment?: WorkshopEnvironment,
  ) => Promise<z.input<typeof workshopPublicationRetryMutationSchemaV1>>;
}>;

export type WorkshopPublicationHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  getRequestService: () => WorkshopPublicationRouteService;
}>;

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

export function createWorkshopPublicationHttpHandlers(
  dependencies: WorkshopPublicationHandlerDependencies,
) {
  function disabled(): Response | null {
    return dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'
      ? null
      : workshopPublicationHttpError('NOT_FOUND');
  }

  function assertMutationBoundary(request: Request): Response | null {
    const result = evaluateWorkshopBrowserMutation(
      request,
      dependencies.environment,
    );
    if (result.ok) return null;
    return workshopPublicationHttpError(
      result.reason === 'CONFIGURATION_INVALID'
        ? 'SERVICE_UNAVAILABLE'
        : 'FORBIDDEN',
    );
  }

  async function getPublicationStatus(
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
      const status = await dependencies.getRequestService().getPublicationStatus(
        request,
        parameters,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopPublicationStatusResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
        data: status,
      }, { headers: WORKSHOP_PUBLICATION_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopPublicationHttpError(error);
    }
  }

  async function retryPublication(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = assertMutationBoundary(request);
    if (denied) return denied;
    const parameters = await readPublicationParameters(params);
    if (!parameters) return workshopPublicationHttpError('NOT_FOUND');
    if (request.method !== 'POST' || !hasNoQueryParameters(request)) {
      return workshopPublicationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopJson(
      request,
      retryWorkshopPublicationCommandSchemaV1,
    );
    if (!body.ok) return workshopPublicationHttpError(body.code, body.status);
    if (body.value.data.releasePublicationId !== parameters.releasePublicationId) {
      return workshopPublicationHttpError('INVALID_REQUEST');
    }

    try {
      const result = workshopPublicationRetryMutationSchemaV1.parse(
        await dependencies.getRequestService().retryPublication(
          request,
          body.value.data,
          dependencies.environment,
        ),
      );
      return workshopBrowserJsonResponse(workshopPublicationStatusResponseSchemaV1, {
        schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
        data: result.value,
      }, {
        status: result.changed ? 201 : 200,
        headers: WORKSHOP_PUBLICATION_NO_STORE_HEADERS,
      });
    } catch (error) {
      return mapWorkshopPublicationHttpError(error);
    }
  }

  return Object.freeze({ getPublicationStatus, retryPublication });
}

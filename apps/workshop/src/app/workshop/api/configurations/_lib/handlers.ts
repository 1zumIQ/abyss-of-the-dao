import 'server-only';

import { z } from 'zod';

import {
  hasNoRequestBody,
  hasNoQueryParameters,
} from '@/app/workshop/api/_lib/http';
import {
  workshopConfigurationDetailResponseEnvelopeSchemaV1,
  workshopConfigurationIdSchema,
  workshopConfigurationListResponseEnvelopeSchemaV1,
  workshopConfigurationListQueryCodec,
  workshopConfigurationListQueryDataSchemaV1,
  WorkshopConfigurationProtocolSchemaVersion,
  type WorkshopConfigurationListDataV1,
  type WorkshopConfigurationListQueryV1,
  type WorkshopConfigurationReadModelV1,
} from '@/modules/configuration/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';

import {
  mapWorkshopConfigurationHttpError,
  WORKSHOP_CONFIGURATION_NO_STORE_HEADERS,
  workshopConfigurationHttpError,
} from './http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type DynamicParameters = Readonly<Record<string, string>>;

const configurationParametersSchema = z.strictObject({
  configurationId: workshopConfigurationIdSchema,
});

export type WorkshopConfigurationHttpRequestService = Readonly<{
  list: (
    request: Request,
    query: WorkshopConfigurationListQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationListDataV1>;
  get: (
    request: Request,
    configurationId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationReadModelV1>;
}>;

export type WorkshopConfigurationHandlerDependencies = Readonly<{
  environment: WorkshopEnvironment;
  getRequestService: () => WorkshopConfigurationHttpRequestService;
}>;

async function readParameters(
  params: Promise<DynamicParameters>,
): Promise<z.infer<typeof configurationParametersSchema> | null> {
  try {
    const parsed = configurationParametersSchema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function createWorkshopConfigurationHttpHandlers(
  dependencies: WorkshopConfigurationHandlerDependencies,
) {
  function disabled(): Response | null {
    return dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'
      ? null
      : workshopConfigurationHttpError('NOT_FOUND');
  }

  function invalidRead(request: Request): Response | null {
    return hasNoRequestBody(request) && hasNoQueryParameters(request)
      ? null
      : workshopConfigurationHttpError('INVALID_REQUEST');
  }

  async function list(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    if (!hasNoRequestBody(request)) return workshopConfigurationHttpError('INVALID_REQUEST');
    const url = new URL(request.url);
    if ([...url.searchParams.keys()].some((key) => key !== 'cursor' && key !== 'limit')) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    if (
      url.searchParams.getAll('cursor').length > 1
      || url.searchParams.getAll('limit').length > 1
    ) return workshopConfigurationHttpError('INVALID_REQUEST');
    const rawLimit = url.searchParams.get('limit');
    if (rawLimit !== null && !/^[1-9][0-9]*$/u.test(rawLimit)) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    const parsedQuery = workshopConfigurationListQueryDataSchemaV1.safeParse({
      ...(url.searchParams.has('cursor')
        ? { cursor: url.searchParams.get('cursor') }
        : {}),
      ...(url.searchParams.has('limit')
        ? { limit: Number(rawLimit) }
        : {}),
    });
    if (!parsedQuery.success) return workshopConfigurationHttpError('INVALID_REQUEST');
    const query = workshopConfigurationListQueryCodec.encode(parsedQuery.data);
    try {
      const page = await dependencies.getRequestService().list(
        request,
        query,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopConfigurationListResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
        data: page,
      }, { headers: WORKSHOP_CONFIGURATION_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopConfigurationHttpError(error);
    }
  }

  async function get(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const invalid = invalidRead(request);
    if (invalid) return invalid;
    const parameters = await readParameters(params);
    if (!parameters) return workshopConfigurationHttpError('NOT_FOUND');
    try {
      const value = await dependencies.getRequestService().get(
        request,
        parameters.configurationId,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopConfigurationDetailResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
        data: value,
      }, { headers: WORKSHOP_CONFIGURATION_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopConfigurationHttpError(error);
    }
  }

  return Object.freeze({
    list,
    get,
  });
}

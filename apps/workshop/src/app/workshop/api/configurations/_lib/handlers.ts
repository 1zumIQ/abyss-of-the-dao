import 'server-only';

import { z } from 'zod';

import { evaluateWorkshopBrowserMutation } from '@/app/workshop/api/_lib/browser-mutation';
import {
  hasNoQueryParameters,
  hasNoRequestBody,
} from '@/app/workshop/api/_lib/http';
import {
  applyConfigurationUpgradeCommandEnvelopeSchemaV1,
  createConfigurationCommandEnvelopeSchemaV1,
  deleteConfigurationCommandEnvelopeSchemaV1,
  patchConfigurationCommandEnvelopeSchemaV1,
  planConfigurationUpgradeCommandEnvelopeSchemaV1,
  workshopConfigurationBootstrapResponseEnvelopeSchemaV1,
  workshopConfigurationDeletionResponseEnvelopeSchemaV1,
  workshopConfigurationDetailResponseEnvelopeSchemaV1,
  workshopConfigurationIdSchema,
  workshopConfigurationListResponseEnvelopeSchemaV1,
  workshopConfigurationListQueryCodec,
  workshopConfigurationListQueryDataSchemaV1,
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationUpgradePlanResponseEnvelopeSchemaV1,
  type ApplyConfigurationUpgradeCommandV1,
  type ConfigurationUpgradePlanResultV1,
  type CreateConfigurationCommandV1,
  type DeleteConfigurationCommandV1,
  type PatchConfigurationCommandV1,
  type PlanConfigurationUpgradeCommandV1,
  type WorkshopConfigurationBootstrapV1,
  type WorkshopConfigurationDeletionResultV1,
  type WorkshopConfigurationListDataV1,
  type WorkshopConfigurationListQueryV1,
  type WorkshopConfigurationReadModelV1,
} from '@/modules/configuration/domain';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';

import {
  mapWorkshopConfigurationHttpError,
  parseWorkshopConfigurationJson,
  WORKSHOP_CONFIGURATION_NO_STORE_HEADERS,
  WORKSHOP_CONFIGURATION_PATCH_JSON_MAX_BYTES,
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
  bootstrap: (
    request: Request,
    command: CreateConfigurationCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationBootstrapV1>;
  create: (
    request: Request,
    command: CreateConfigurationCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationReadModelV1>;
  patch: (
    request: Request,
    command: PatchConfigurationCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationReadModelV1>;
  delete: (
    request: Request,
    command: DeleteConfigurationCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<WorkshopConfigurationDeletionResultV1>;
  planUpgrade: (
    request: Request,
    command: PlanConfigurationUpgradeCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ConfigurationUpgradePlanResultV1>;
  applyUpgrade: (
    request: Request,
    command: ApplyConfigurationUpgradeCommandV1,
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

  function mutationDenied(request: Request): Response | null {
    const guard = evaluateWorkshopBrowserMutation(request, dependencies.environment);
    if (guard.ok) return null;
    return workshopConfigurationHttpError(
      guard.reason === 'CONFIGURATION_INVALID' ? 'SERVICE_UNAVAILABLE' : 'FORBIDDEN',
    );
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

  async function create(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = mutationDenied(request);
    if (denied) return denied;
    if (!hasNoQueryParameters(request)) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopConfigurationJson(
      request,
      createConfigurationCommandEnvelopeSchemaV1,
    );
    if (!body.ok) return workshopConfigurationHttpError(body.code, { status: body.status });
    try {
      const value = await dependencies.getRequestService().create(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopConfigurationDetailResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
        data: value,
      }, {
        status: 201,
        headers: {
          ...WORKSHOP_CONFIGURATION_NO_STORE_HEADERS,
          Location: `/workshop/api/configurations/${value.configuration.configurationId}`,
        },
      });
    } catch (error) {
      return mapWorkshopConfigurationHttpError(error);
    }
  }

  async function bootstrap(request: Request): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = mutationDenied(request);
    if (denied) return denied;
    if (!hasNoQueryParameters(request)) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopConfigurationJson(
      request,
      createConfigurationCommandEnvelopeSchemaV1,
    );
    if (!body.ok) return workshopConfigurationHttpError(body.code, { status: body.status });
    try {
      const value = await dependencies.getRequestService().bootstrap(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopConfigurationBootstrapResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
        data: value,
      }, { headers: WORKSHOP_CONFIGURATION_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopConfigurationHttpError(error);
    }
  }

  async function patch(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = mutationDenied(request);
    if (denied) return denied;
    const parameters = await readParameters(params);
    if (!parameters) return workshopConfigurationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopConfigurationJson(
      request,
      patchConfigurationCommandEnvelopeSchemaV1,
      { maxBytes: WORKSHOP_CONFIGURATION_PATCH_JSON_MAX_BYTES },
    );
    if (!body.ok) return workshopConfigurationHttpError(body.code, { status: body.status });
    if (body.value.data.configurationId !== parameters.configurationId) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    try {
      const value = await dependencies.getRequestService().patch(
        request,
        body.value,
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

  async function deleteConfiguration(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = mutationDenied(request);
    if (denied) return denied;
    const parameters = await readParameters(params);
    if (!parameters) return workshopConfigurationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopConfigurationJson(
      request,
      deleteConfigurationCommandEnvelopeSchemaV1,
    );
    if (!body.ok) return workshopConfigurationHttpError(body.code, { status: body.status });
    if (body.value.data.configurationId !== parameters.configurationId) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    try {
      const value = await dependencies.getRequestService().delete(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopConfigurationDeletionResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
        data: value,
      }, { headers: WORKSHOP_CONFIGURATION_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopConfigurationHttpError(error);
    }
  }

  async function planUpgrade(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = mutationDenied(request);
    if (denied) return denied;
    const parameters = await readParameters(params);
    if (!parameters) return workshopConfigurationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopConfigurationJson(
      request,
      planConfigurationUpgradeCommandEnvelopeSchemaV1,
    );
    if (!body.ok) return workshopConfigurationHttpError(body.code, { status: body.status });
    if (body.value.data.configurationId !== parameters.configurationId) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    try {
      const value = await dependencies.getRequestService().planUpgrade(
        request,
        body.value,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopConfigurationUpgradePlanResponseEnvelopeSchemaV1, {
        schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
        data: value,
      }, { headers: WORKSHOP_CONFIGURATION_NO_STORE_HEADERS });
    } catch (error) {
      return mapWorkshopConfigurationHttpError(error);
    }
  }

  async function applyUpgrade(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const unavailable = disabled();
    if (unavailable) return unavailable;
    const denied = mutationDenied(request);
    if (denied) return denied;
    const parameters = await readParameters(params);
    if (!parameters) return workshopConfigurationHttpError('NOT_FOUND');
    if (!hasNoQueryParameters(request)) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    const body = await parseWorkshopConfigurationJson(
      request,
      applyConfigurationUpgradeCommandEnvelopeSchemaV1,
    );
    if (!body.ok) return workshopConfigurationHttpError(body.code, { status: body.status });
    if (body.value.data.configurationId !== parameters.configurationId) {
      return workshopConfigurationHttpError('INVALID_REQUEST');
    }
    try {
      const value = await dependencies.getRequestService().applyUpgrade(
        request,
        body.value,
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
    create,
    bootstrap,
    patch,
    delete: deleteConfiguration,
    planUpgrade,
    applyUpgrade,
  });
}

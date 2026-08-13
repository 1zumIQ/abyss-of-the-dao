import 'server-only';

import {
  createUnprovisionedAuthoringDashboard,
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringDashboardSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorReadModelSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListSchemaV1,
  workshopAuthoringEntryReadModelSchemaV1,
  workshopAuthoringReadmeReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
  workshopAuthoringValidationFindingsPageSchemaV1,
  workshopDraftIdSchema,
} from '@/modules/authoring/domain';
import type {
  WorkshopAuthoringReadModelRequestService,
} from '@/modules/authoring/server/read-model-request-service';
import {
  WorkshopAuthoringReadModelError,
} from '@/modules/authoring/server/read-model';
import { draftStylePathSchemaV1, entryIdSchema } from '@/modules/content/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import { z } from 'zod';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringHttpFailure,
  workshopAuthoringHttpError,
} from './authoring-http';
import { hasNoQueryParameters, hasNoRequestBody } from './http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;

const draftParametersSchema = z.strictObject({ draftId: workshopDraftIdSchema });
const entryParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  entryId: entryIdSchema,
});
const styleParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  styleName: z.string().regex(/^[a-z][a-z0-9_-]*\.css$/u),
}).transform(({ draftId, styleName }) => ({
  draftId,
  path: draftStylePathSchemaV1.parse(`assets/${styleName}`),
}));
const findingsOffsetSchema = z.coerce.number().int().nonnegative().safe();

export type WorkshopAuthoringReadHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopAuthoringReadModelRequestService;
  hasSession: (
    request: Request,
    environment: WorkshopEnvironment,
  ) => Promise<boolean>;
  environment: WorkshopEnvironment;
}>;

async function readParameters<Parameters>(
  params: Promise<DynamicParameters>,
  schema: z.ZodType<Parameters>,
): Promise<Parameters | null> {
  try {
    const parsed = schema.safeParse(await params);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function readFindingsOffset(request: Request): number | null {
  const search = new URL(request.url).searchParams;
  if ([...search.keys()].some((key) => key !== 'offset')) return null;
  const values = search.getAll('offset');
  if (values.length > 1) return null;
  const parsed = findingsOffsetSchema.safeParse(values[0] ?? 0);
  return parsed.success ? parsed.data : null;
}

function mapReadError(error: unknown) {
  if (error instanceof WorkshopIdentityError) {
    if (error.code === 'AUTHENTICATION_REQUIRED') {
      return workshopAuthoringHttpFailure('AUTHENTICATION_REQUIRED', 401);
    }
    if (error.code === 'PROFILE_BANNED' || error.code === 'FORBIDDEN') {
      return workshopAuthoringHttpFailure('FORBIDDEN', 403);
    }
  }
  if (error instanceof WorkshopAuthoringReadModelError) {
    return workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503);
  }
  return workshopAuthoringHttpFailure('SERVICE_UNAVAILABLE', 503);
}

export function createWorkshopAuthoringReadHttpHandlers(
  dependencies: WorkshopAuthoringReadHandlerDependencies,
) {
  function preflight(request: Request, allowFindingsQuery = false): Response | null {
    if (dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return workshopAuthoringHttpError('NOT_FOUND', 404);
    }
    if (
      request.method !== 'GET'
      || !hasNoRequestBody(request)
      || (!allowFindingsQuery && !hasNoQueryParameters(request))
    ) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    return null;
  }

  async function readDraftSection<Parameters, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      parametersSchema: z.ZodType<Parameters>;
      responseSchema: z.ZodType<Result>;
      operation: string;
      read: (
        service: WorkshopAuthoringReadModelRequestService,
        parameters: Parameters,
      ) => Promise<Result | null>;
    }>,
  ): Promise<Response> {
    const rejected = preflight(request);
    if (rejected) return rejected;
    const parameters = await readParameters(params, options.parametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    try {
      const result = await options.read(dependencies.getRequestService(), parameters);
      return result === null
        ? workshopAuthoringHttpError('NOT_FOUND', 404)
        : workshopAuthoringDataResponse(options.responseSchema, result);
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        options.operation,
        mapReadError,
        request,
      );
    }
  }

  async function getDashboard(request: Request): Promise<Response> {
    const rejected = preflight(request);
    if (rejected) return rejected;
    try {
      const result: unknown = await dependencies
        .getRequestService().getDashboard(
        request,
        dependencies.environment,
      );
      if (result === null) {
        if (await dependencies.hasSession(
          request,
          dependencies.environment,
        )) {
          return workshopAuthoringDataResponse(
            workshopAuthoringDashboardSchemaV1,
            createUnprovisionedAuthoringDashboard(),
          );
        }
        return workshopAuthoringHttpError('AUTHENTICATION_REQUIRED', 401);
      }
      const parsed = workshopAuthoringDashboardSchemaV1.safeParse(result);
      return parsed.success
        ? workshopAuthoringDataResponse(workshopAuthoringDashboardSchemaV1, parsed.data)
        : workshopAuthoringHttpError('SERVICE_UNAVAILABLE', 503);
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'get_dashboard',
        mapReadError,
        request,
      );
    }
  }

  const getEditorShell = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: draftParametersSchema,
      responseSchema: workshopAuthoringEditorReadModelSchemaV1,
      operation: 'get_editor_shell',
      read: (service, { draftId }) => service.getEditorShell(
        request,
        draftId,
        dependencies.environment,
      ),
    })
  );
  const getBasic = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: draftParametersSchema,
      responseSchema: workshopAuthoringEditorBasicSchemaV1,
      operation: 'get_editor_basic',
      read: (service, { draftId }) => service.getEditorBasic(
        request,
        draftId,
        dependencies.environment,
      ),
    })
  );
  const getRelations = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: draftParametersSchema,
      responseSchema: workshopAuthoringEditorRelationsSchemaV1,
      operation: 'get_editor_relations',
      read: (service, { draftId }) => service.getEditorRelations(
        request,
        draftId,
        dependencies.environment,
      ),
    })
  );
  const getEntries = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: draftParametersSchema,
      responseSchema: workshopAuthoringEntryListSchemaV1,
      operation: 'get_entry_list',
      read: (service, { draftId }) => service.getEntryList(
        request,
        draftId,
        dependencies.environment,
      ),
    })
  );
  const getEntry = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: entryParametersSchema,
      responseSchema: workshopAuthoringEntryReadModelSchemaV1,
      operation: 'get_entry',
      read: (service, address) => service.getEntry(
        request,
        address,
        dependencies.environment,
      ),
    })
  );
  const getReadme = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: draftParametersSchema,
      responseSchema: workshopAuthoringReadmeReadModelSchemaV1,
      operation: 'get_readme',
      read: (service, { draftId }) => service.getReadme(
        request,
        draftId,
        dependencies.environment,
      ),
    })
  );
  const getStyles = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: draftParametersSchema,
      responseSchema: workshopAuthoringStyleListSchemaV1,
      operation: 'get_style_list',
      read: (service, { draftId }) => service.getStyleList(
        request,
        draftId,
        dependencies.environment,
      ),
    })
  );
  const getStyle = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: styleParametersSchema,
      responseSchema: workshopAuthoringStyleReadModelSchemaV1,
      operation: 'get_style',
      read: (service, address) => service.getStyle(
        request,
        address,
        dependencies.environment,
      ),
    })
  );
  const getAssets = (request: Request, params: Promise<DynamicParameters>) => (
    readDraftSection(request, params, {
      parametersSchema: draftParametersSchema,
      responseSchema: workshopAuthoringAssetsReadModelSchemaV1,
      operation: 'get_assets',
      read: (service, { draftId }) => service.getAssets(
        request,
        draftId,
        dependencies.environment,
      ),
    })
  );

  async function getValidationFindings(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const rejected = preflight(request, true);
    if (rejected) return rejected;
    const parameters = await readParameters(params, draftParametersSchema);
    const offset = readFindingsOffset(request);
    if (!parameters || offset === null) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result: unknown = await dependencies
        .getRequestService().getValidationFindings(
        request,
        { draftId: parameters.draftId, offset },
        dependencies.environment,
      );
      if (result === null) return workshopAuthoringHttpError('NOT_FOUND', 404);
      const parsed = workshopAuthoringValidationFindingsPageSchemaV1.safeParse(result);
      return parsed.success
        ? workshopAuthoringDataResponse(
            workshopAuthoringValidationFindingsPageSchemaV1,
            parsed.data,
          )
        : workshopAuthoringHttpError('SERVICE_UNAVAILABLE', 503);
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'get_validation_findings',
        mapReadError,
        request,
      );
    }
  }

  return Object.freeze({
    getDashboard,
    getEditorShell,
    getBasic,
    getRelations,
    getEntries,
    getEntry,
    getReadme,
    getStyles,
    getStyle,
    getAssets,
    getValidationFindings,
  });
}

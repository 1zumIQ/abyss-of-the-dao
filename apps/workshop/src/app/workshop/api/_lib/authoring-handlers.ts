import 'server-only';

import {
  createDraftEntryCommandSchemaV1,
  createDraftStyleCommandSchemaV1,
  createNextVersionDraftCommandSchemaV1,
  createPackageDraftCommandSchemaV1,
  createPortraitVariantCommandSchemaV1,
  deleteDraftEntryCommandSchemaV1,
  deleteDraftStyleCommandSchemaV1,
  deletePortraitVariantCommandSchemaV1,
  deleteUnpublishedPackageCommandSchemaV1,
  reorderDraftEntriesCommandSchemaV1,
  reorderDraftStylesCommandSchemaV1,
  updateDraftBasicCommandSchemaV1,
  updateDraftEntryCommandSchemaV1,
  updateDraftReadmeCommandSchemaV1,
  updateDraftRelationsCommandSchemaV1,
  updateDraftStyleCommandSchemaV1,
  convertDraftEntryCommandSchemaV1,
  workshopDraftIdSchema,
  workshopPackageRecordIdSchema,
} from '@/modules/authoring/domain';
import type {
  WorkshopAuthoringRequestService,
} from '@/modules/authoring/server/request-service';
import { draftStylePathSchemaV1, entryIdSchema, variantIdSchema } from '@/modules/content/domain';
import {
  DYMOD_MAX_CSS_FILE_BYTES,
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES,
  DYMOD_MAX_README_BYTES,
} from '@/modules/dymod/domain';
import { z } from 'zod';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  projectWorkshopAuthoringHttpError,
  workshopAuthoringHttpError,
  workshopCreatedDraftEntryHttpResponseSchemaV1,
  workshopCreatedNextVersionDraftHttpResponseSchemaV1,
  workshopCreatedPackageDraftHttpResponseSchemaV1,
  workshopCreatedPortraitVariantHttpResponseSchemaV1,
  workshopDeletedUnpublishedPackageHttpResponseSchemaV1,
  workshopSavedAuthoringDraftHttpResponseSchemaV1,
} from './authoring-http';
import { evaluateWorkshopBrowserMutation } from './browser-mutation';
import {
  WORKSHOP_API_JSON_MAX_BYTES,
  WORKSHOP_API_NO_STORE_HEADERS,
  hasNoQueryParameters,
  parseWorkshopJson,
} from './http';

export const WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES = WORKSHOP_API_JSON_MAX_BYTES;
export const WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES =
  DYMOD_MAX_ENTRY_DOCUMENT_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_README_COMMAND_JSON_MAX_BYTES =
  DYMOD_MAX_README_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES =
  DYMOD_MAX_CSS_FILE_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;

const packageParametersSchema = z.strictObject({
  packageRecordId: workshopPackageRecordIdSchema,
});
const draftParametersSchema = z.strictObject({ draftId: workshopDraftIdSchema });
const entryParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  entryId: entryIdSchema,
});
const variantParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  entryId: entryIdSchema,
  variantId: variantIdSchema,
});
const styleParametersSchema = z.strictObject({
  draftId: workshopDraftIdSchema,
  styleName: z.string().regex(/^[a-z][a-z0-9_-]*\.css$/u),
}).transform(({ draftId, styleName }) => ({
  draftId,
  path: draftStylePathSchemaV1.parse(`assets/${styleName}`),
}));

export type WorkshopAuthoringHandlerDependencies = Readonly<{
  getRequestService: () => WorkshopAuthoringRequestService;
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

export function createWorkshopAuthoringHttpHandlers(
  dependencies: WorkshopAuthoringHandlerDependencies,
) {
  function disabled(): Response | null {
    return dependencies.environment.DAOYUAN_WORKSHOP_ZONE_ENABLED === 'true'
      ? null
      : workshopAuthoringHttpError('NOT_FOUND', 404);
  }

  function mutationPreflight(request: Request, method: string): Response | null {
    const unavailable = disabled();
    if (unavailable) return unavailable;

    const guard = evaluateWorkshopBrowserMutation(request, dependencies.environment);
    if (!guard.ok) {
      return guard.reason === 'CONFIGURATION_INVALID'
        ? workshopAuthoringHttpError('SERVICE_UNAVAILABLE', 503)
        : workshopAuthoringHttpError('FORBIDDEN', 403);
    }
    if (request.method !== method || !hasNoQueryParameters(request)) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    return null;
  }

  async function readCommand<Command>(
    request: Request,
    method: string,
    schema: z.ZodType<Command>,
    maxBytes = WORKSHOP_API_JSON_MAX_BYTES,
  ): Promise<
    | Readonly<{ ok: true; command: Command }>
    | Readonly<{ ok: false; response: Response }>
  > {
    const rejected = mutationPreflight(request, method);
    if (rejected) return { ok: false, response: rejected };
    const body = await parseWorkshopJson(request, schema, { maxBytes });
    return body.ok
      ? { ok: true, command: body.value }
      : { ok: false, response: workshopAuthoringHttpError(body.code, body.status) };
  }

  async function createPackage(
    request: Request,
    type: 'dlc' | 'mod',
  ): Promise<Response> {
    const parsed = await readCommand(request, 'POST', createPackageDraftCommandSchemaV1);
    if (!parsed.ok) return parsed.response;
    try {
      const service = dependencies.getRequestService();
      const result = type === 'mod'
        ? await service.createMod(request, parsed.command, dependencies.environment)
        : await service.createDlc(request, parsed.command, dependencies.environment);
      return workshopBrowserJsonResponse(workshopCreatedPackageDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        type === 'mod' ? 'create_mod' : 'create_dlc',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function createNextVersion(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const parsed = await readCommand(
      request,
      'POST',
      createNextVersionDraftCommandSchemaV1,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, packageParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    if (parsed.command.data.packageRecordId !== parameters.packageRecordId) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().createNextVersionDraft(
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopCreatedNextVersionDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'create_next_version',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function deleteUnpublishedPackage(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const parsed = await readCommand(
      request,
      'DELETE',
      deleteUnpublishedPackageCommandSchemaV1,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, packageParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    if (parsed.command.data.packageRecordId !== parameters.packageRecordId) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().deleteUnpublishedPackage(
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopDeletedUnpublishedPackageHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'delete_unpublished_package',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function mutateDraft<Command extends Readonly<{ data: Readonly<{ draftId: string }> }>>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      method: 'POST' | 'PUT';
      schema: z.ZodType<Command>;
      maxBytes?: number;
      operation: string;
      invoke: (
        service: WorkshopAuthoringRequestService,
        command: Command,
      ) => ReturnType<WorkshopAuthoringRequestService['updateBasic']>;
    }>,
  ): Promise<Response> {
    const parsed = await readCommand(
      request,
      options.method,
      options.schema,
      options.maxBytes,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, draftParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    if (parsed.command.data.draftId !== parameters.draftId) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result = await options.invoke(dependencies.getRequestService(), parsed.command);
      return workshopBrowserJsonResponse(workshopSavedAuthoringDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        options.operation,
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  const sectionMutation = <
    Command extends Readonly<{ data: Readonly<{ draftId: string }> }>,
  >(
    request: Request,
    params: Promise<DynamicParameters>,
    schema: z.ZodType<Command>,
    operation: keyof Pick<
      WorkshopAuthoringRequestService,
      | 'updateBasic'
      | 'updateRelations'
      | 'updateReadme'
      | 'reorderStyles'
      | 'reorderEntries'
    >,
    maxBytes?: number,
  ) => mutateDraft(request, params, {
    method: 'PUT',
    schema,
    maxBytes,
    operation,
    invoke: (service, command) => service[operation](
      request,
      command,
      dependencies.environment,
    ),
  });

  async function createEntry(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const parsed = await readCommand(request, 'POST', createDraftEntryCommandSchemaV1);
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, draftParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    if (parsed.command.data.draftId !== parameters.draftId) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().createEntry(
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopCreatedDraftEntryHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'create_entry',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function mutateEntry<Command extends Readonly<{
    data: Readonly<{ draftId: string; entryId: string }>;
  }>>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      method: 'DELETE' | 'POST' | 'PUT';
      schema: z.ZodType<Command>;
      maxBytes?: number;
      operation: 'convertEntry' | 'deleteEntry' | 'updateEntry';
    }>,
  ): Promise<Response> {
    const parsed = await readCommand(
      request,
      options.method,
      options.schema,
      options.maxBytes,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, entryParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    if (
      parsed.command.data.draftId !== parameters.draftId
      || parsed.command.data.entryId !== parameters.entryId
    ) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService()[options.operation](
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopSavedAuthoringDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        options.operation,
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function createPortraitVariant(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const parsed = await readCommand(request, 'POST', createPortraitVariantCommandSchemaV1);
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, entryParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    if (
      parsed.command.data.draftId !== parameters.draftId
      || parsed.command.data.entryId !== parameters.entryId
    ) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().createPortraitVariant(
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopCreatedPortraitVariantHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'create_portrait_variant',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function deletePortraitVariant(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const parsed = await readCommand(request, 'DELETE', deletePortraitVariantCommandSchemaV1);
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, variantParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    if (
      parsed.command.data.draftId !== parameters.draftId
      || parsed.command.data.entryId !== parameters.entryId
      || parsed.command.data.variantId !== parameters.variantId
    ) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService().deletePortraitVariant(
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopSavedAuthoringDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        'delete_portrait_variant',
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  async function mutateStyle<Command extends Readonly<{
    data: Readonly<{ draftId: string; path: string }>;
  }>>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      method: 'DELETE' | 'PUT';
      schema: z.ZodType<Command>;
      operation: 'deleteStyle' | 'updateStyle';
    }>,
  ): Promise<Response> {
    const parsed = await readCommand(
      request,
      options.method,
      options.schema,
      options.method === 'PUT' ? WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES : undefined,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, styleParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    if (
      parsed.command.data.draftId !== parameters.draftId
      || parsed.command.data.path !== parameters.path
    ) {
      return workshopAuthoringHttpError('INVALID_REQUEST', 400);
    }
    try {
      const result = await dependencies.getRequestService()[options.operation](
        request,
        parsed.command,
        dependencies.environment,
      );
      return workshopBrowserJsonResponse(workshopSavedAuthoringDraftHttpResponseSchemaV1, {
        schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
        data: result,
      }, { headers: WORKSHOP_API_NO_STORE_HEADERS });
    } catch (error) {
      return mapAndReportWorkshopHttpFailure(
        error,
        'authoring',
        options.operation,
        projectWorkshopAuthoringHttpError,
        request,
      );
    }
  }

  return Object.freeze({
    createMod: (request: Request) => createPackage(request, 'mod'),
    createDlc: (request: Request) => createPackage(request, 'dlc'),
    createNextVersion,
    deleteUnpublishedPackage,
    updateBasic: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      updateDraftBasicCommandSchemaV1,
      'updateBasic',
    ),
    updateRelations: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      updateDraftRelationsCommandSchemaV1,
      'updateRelations',
    ),
    updateReadme: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      updateDraftReadmeCommandSchemaV1,
      'updateReadme',
      WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
    ),
    createStyle: (request: Request, params: Promise<DynamicParameters>) => mutateDraft(
      request,
      params,
      {
        method: 'POST',
        operation: 'createStyle',
        schema: createDraftStyleCommandSchemaV1,
        maxBytes: WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES,
        invoke: (service, command) => service.createStyle(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    updateStyle: (request: Request, params: Promise<DynamicParameters>) => mutateStyle(
      request,
      params,
      { method: 'PUT', schema: updateDraftStyleCommandSchemaV1, operation: 'updateStyle' },
    ),
    deleteStyle: (request: Request, params: Promise<DynamicParameters>) => mutateStyle(
      request,
      params,
      { method: 'DELETE', schema: deleteDraftStyleCommandSchemaV1, operation: 'deleteStyle' },
    ),
    reorderStyles: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      reorderDraftStylesCommandSchemaV1,
      'reorderStyles',
    ),
    createEntry,
    updateEntry: (request: Request, params: Promise<DynamicParameters>) => mutateEntry(
      request,
      params,
      {
        method: 'PUT',
        schema: updateDraftEntryCommandSchemaV1,
        maxBytes: WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES,
        operation: 'updateEntry',
      },
    ),
    convertEntry: (request: Request, params: Promise<DynamicParameters>) => mutateEntry(
      request,
      params,
      { method: 'POST', schema: convertDraftEntryCommandSchemaV1, operation: 'convertEntry' },
    ),
    deleteEntry: (request: Request, params: Promise<DynamicParameters>) => mutateEntry(
      request,
      params,
      { method: 'DELETE', schema: deleteDraftEntryCommandSchemaV1, operation: 'deleteEntry' },
    ),
    reorderEntries: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      reorderDraftEntriesCommandSchemaV1,
      'reorderEntries',
    ),
    createPortraitVariant,
    deletePortraitVariant,
  });
}

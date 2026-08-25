import 'server-only';

import {
  convertDraftEntryBodySchemaV1,
  convertDraftEntryCommandSchemaV1,
  createDraftEntryBodySchemaV1,
  createDraftEntryCommandSchemaV1,
  createDraftStyleBodySchemaV1,
  createDraftStyleCommandSchemaV1,
  createNextVersionDraftBodySchemaV1,
  createNextVersionDraftCommandSchemaV1,
  createPackageDraftCommandSchemaV1,
  deleteDraftEntryBodySchemaV1,
  deleteDraftEntryCommandSchemaV1,
  deleteDraftStyleBodySchemaV1,
  deleteDraftStyleCommandSchemaV1,
  deleteUnpublishedPackageBodySchemaV1,
  deleteUnpublishedPackageCommandSchemaV1,
  importDraftEntriesBodySchemaV1,
  importDraftEntriesCommandSchemaV1,
  reorderDraftEntriesBodySchemaV1,
  reorderDraftEntriesCommandSchemaV1,
  reorderDraftStylesBodySchemaV1,
  reorderDraftStylesCommandSchemaV1,
  updateDraftBasicBodySchemaV1,
  updateDraftBasicCommandSchemaV1,
  updateDraftEntryBodySchemaV1,
  updateDraftEntryCommandSchemaV1,
  updateDraftReadmeBodySchemaV1,
  updateDraftReadmeCommandSchemaV1,
  updateDraftRelationsBodySchemaV1,
  updateDraftRelationsCommandSchemaV1,
  updateDraftStyleBodySchemaV1,
  updateDraftStyleCommandSchemaV1,
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_COMMAND_BYTES,
  workshopDraftIdSchema,
  workshopPackageRecordIdSchema,
} from '@/modules/authoring/domain';
import type {
  WorkshopAuthoringRequestService,
} from '@/modules/authoring/server/request-service';
import { draftStylePathSchemaV1, entryIdSchema } from '@/modules/content/domain';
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
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_README_COMMAND_JSON_MAX_BYTES =
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES =
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;
export const WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES =
  WORKSHOP_TAVERN_JSON_IMPORT_MAX_COMMAND_BYTES + WORKSHOP_AUTHORING_COMMAND_OVERHEAD_BYTES;

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;
type DynamicParameters = Readonly<Record<string, string | readonly string[]>>;
type AuthoringMutationBody = Readonly<{
  schemaVersion: 1;
  data: object;
}>;

const packageParametersSchema = z.strictObject({
  packageRecordId: workshopPackageRecordIdSchema,
});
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

function assembleCommand<Command>(
  schema: z.ZodType<Command>,
  body: AuthoringMutationBody,
  locator: object,
): Command {
  return schema.parse({
    schemaVersion: body.schemaVersion,
    data: { ...body.data, ...locator },
  });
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
      createNextVersionDraftBodySchemaV1,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, packageParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleCommand(
      createNextVersionDraftCommandSchemaV1,
      parsed.command,
      parameters,
    );
    try {
      const result = await dependencies.getRequestService().createNextVersionDraft(
        request,
        command,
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
      deleteUnpublishedPackageBodySchemaV1,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, packageParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleCommand(
      deleteUnpublishedPackageCommandSchemaV1,
      parsed.command,
      parameters,
    );
    try {
      const result = await dependencies.getRequestService().deleteUnpublishedPackage(
        request,
        command,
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

  async function mutateDraft<Body extends AuthoringMutationBody, Command>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      method: 'POST' | 'PUT';
      bodySchema: z.ZodType<Body>;
      commandSchema: z.ZodType<Command>;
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
      options.bodySchema,
      options.maxBytes,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, draftParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleCommand(options.commandSchema, parsed.command, parameters);
    try {
      const result = await options.invoke(dependencies.getRequestService(), command);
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

  const sectionMutation = <Body extends AuthoringMutationBody, Command>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      bodySchema: z.ZodType<Body>;
      commandSchema: z.ZodType<Command>;
      operation: string;
      invoke: (
        service: WorkshopAuthoringRequestService,
        command: Command,
      ) => ReturnType<WorkshopAuthoringRequestService['updateBasic']>;
      maxBytes?: number;
    }>,
  ) => mutateDraft(request, params, {
    method: 'PUT',
    ...options,
  });

  async function createEntry(
    request: Request,
    params: Promise<DynamicParameters>,
  ): Promise<Response> {
    const parsed = await readCommand(request, 'POST', createDraftEntryBodySchemaV1);
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, draftParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleCommand(createDraftEntryCommandSchemaV1, parsed.command, parameters);
    try {
      const result = await dependencies.getRequestService().createEntry(
        request,
        command,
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

  async function mutateEntry<Body extends AuthoringMutationBody, Command>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      method: 'DELETE' | 'POST' | 'PUT';
      bodySchema: z.ZodType<Body>;
      commandSchema: z.ZodType<Command>;
      maxBytes?: number;
      operation: 'convertEntry' | 'deleteEntry' | 'updateEntry';
      invoke: (
        service: WorkshopAuthoringRequestService,
        command: Command,
      ) => ReturnType<WorkshopAuthoringRequestService['updateBasic']>;
    }>,
  ): Promise<Response> {
    const parsed = await readCommand(
      request,
      options.method,
      options.bodySchema,
      options.maxBytes,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, entryParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleCommand(options.commandSchema, parsed.command, parameters);
    try {
      const result = await options.invoke(dependencies.getRequestService(), command);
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

  async function mutateStyle<Body extends AuthoringMutationBody, Command>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      method: 'DELETE' | 'PUT';
      bodySchema: z.ZodType<Body>;
      commandSchema: z.ZodType<Command>;
      operation: 'deleteStyle' | 'updateStyle';
      invoke: (
        service: WorkshopAuthoringRequestService,
        command: Command,
      ) => ReturnType<WorkshopAuthoringRequestService['updateBasic']>;
    }>,
  ): Promise<Response> {
    const parsed = await readCommand(
      request,
      options.method,
      options.bodySchema,
      options.method === 'PUT' ? WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES : undefined,
    );
    if (!parsed.ok) return parsed.response;
    const parameters = await readParameters(params, styleParametersSchema);
    if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const command = assembleCommand(options.commandSchema, parsed.command, parameters);
    try {
      const result = await options.invoke(dependencies.getRequestService(), command);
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
      {
        bodySchema: updateDraftBasicBodySchemaV1,
        commandSchema: updateDraftBasicCommandSchemaV1,
        operation: 'updateBasic',
        invoke: (service, command) => service.updateBasic(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    updateRelations: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      {
        bodySchema: updateDraftRelationsBodySchemaV1,
        commandSchema: updateDraftRelationsCommandSchemaV1,
        operation: 'updateRelations',
        invoke: (service, command) => service.updateRelations(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    updateReadme: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      {
        bodySchema: updateDraftReadmeBodySchemaV1,
        commandSchema: updateDraftReadmeCommandSchemaV1,
        operation: 'updateReadme',
        maxBytes: WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
        invoke: (service, command) => service.updateReadme(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    createStyle: (request: Request, params: Promise<DynamicParameters>) => mutateDraft(
      request,
      params,
      {
        method: 'POST',
        operation: 'createStyle',
        bodySchema: createDraftStyleBodySchemaV1,
        commandSchema: createDraftStyleCommandSchemaV1,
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
      {
        method: 'PUT',
        bodySchema: updateDraftStyleBodySchemaV1,
        commandSchema: updateDraftStyleCommandSchemaV1,
        operation: 'updateStyle',
        invoke: (service, command) => service.updateStyle(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    deleteStyle: (request: Request, params: Promise<DynamicParameters>) => mutateStyle(
      request,
      params,
      {
        method: 'DELETE',
        bodySchema: deleteDraftStyleBodySchemaV1,
        commandSchema: deleteDraftStyleCommandSchemaV1,
        operation: 'deleteStyle',
        invoke: (service, command) => service.deleteStyle(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    reorderStyles: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      {
        bodySchema: reorderDraftStylesBodySchemaV1,
        commandSchema: reorderDraftStylesCommandSchemaV1,
        operation: 'reorderStyles',
        invoke: (service, command) => service.reorderStyles(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    createEntry,
    importEntries: (request: Request, params: Promise<DynamicParameters>) => mutateDraft(
      request,
      params,
      {
        method: 'POST',
        operation: 'importEntries',
        bodySchema: importDraftEntriesBodySchemaV1,
        commandSchema: importDraftEntriesCommandSchemaV1,
        maxBytes: WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
        invoke: (service, command) => service.importEntries(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    updateEntry: (request: Request, params: Promise<DynamicParameters>) => mutateEntry(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftEntryBodySchemaV1,
        commandSchema: updateDraftEntryCommandSchemaV1,
        maxBytes: WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES,
        operation: 'updateEntry',
        invoke: (service, command) => service.updateEntry(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    convertEntry: (request: Request, params: Promise<DynamicParameters>) => mutateEntry(
      request,
      params,
      {
        method: 'POST',
        bodySchema: convertDraftEntryBodySchemaV1,
        commandSchema: convertDraftEntryCommandSchemaV1,
        operation: 'convertEntry',
        invoke: (service, command) => service.convertEntry(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    deleteEntry: (request: Request, params: Promise<DynamicParameters>) => mutateEntry(
      request,
      params,
      {
        method: 'DELETE',
        bodySchema: deleteDraftEntryBodySchemaV1,
        commandSchema: deleteDraftEntryCommandSchemaV1,
        operation: 'deleteEntry',
        invoke: (service, command) => service.deleteEntry(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
    reorderEntries: (request: Request, params: Promise<DynamicParameters>) => sectionMutation(
      request,
      params,
      {
        bodySchema: reorderDraftEntriesBodySchemaV1,
        commandSchema: reorderDraftEntriesCommandSchemaV1,
        operation: 'reorderEntries',
        invoke: (service, command) => service.reorderEntries(
          request,
          command,
          dependencies.environment,
        ),
      },
    ),
  });
}

import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import {
  convertDraftEntryBodySchemaV1,
  convertDraftEntryCommandSchemaV1,
  createDraftEntryBodySchemaV1,
  createDraftEntryCommandSchemaV1,
  deleteDraftEntriesBodySchemaV1,
  deleteDraftEntriesCommandSchemaV1,
  deleteDraftEntryBodySchemaV1,
  deleteDraftEntryCommandSchemaV1,
  disableEntryRecursionBodySchemaV1,
  disableEntryRecursionCommandSchemaV1,
  importDraftEntriesBodySchemaV1,
  importDraftEntriesCommandSchemaV1,
  reorderDraftEntriesBodySchemaV1,
  reorderDraftEntriesCommandSchemaV1,
  updateDraftEntryBodySchemaV1,
  updateDraftEntryCommandSchemaV1,
} from '@/modules/authoring/domain/entry-mutations';
import {
  createDraftStyleBodySchemaV1,
  createDraftStyleCommandSchemaV1,
  deleteDraftStyleBodySchemaV1,
  deleteDraftStyleCommandSchemaV1,
  reorderDraftStylesBodySchemaV1,
  reorderDraftStylesCommandSchemaV1,
  updateDraftBasicBodySchemaV1,
  updateDraftBasicCommandSchemaV1,
  updateDraftReadmeBodySchemaV1,
  updateDraftReadmeCommandSchemaV1,
  updateDraftOpeningPresetsBodySchemaV2,
  updateDraftOpeningPresetsCommandSchemaV2,
  updateDraftStyleBodySchemaV1,
  updateDraftStyleCommandSchemaV1,
} from '@/modules/authoring/domain/section-mutations';
import {
  workshopDraftIdSchema,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain/contracts';
import {
  convertWorkshopDraftEntry,
  createWorkshopDraftEntry,
  createWorkshopDraftStyle,
  deleteWorkshopDraftEntries,
  deleteWorkshopDraftEntry,
  deleteWorkshopDraftStyle,
  disableWorkshopDraftEntryRecursion,
  importWorkshopDraftEntries,
  reorderWorkshopDraftEntries,
  reorderWorkshopDraftStyles,
  updateWorkshopDraftBasic,
  updateWorkshopDraftEntry,
  updateWorkshopDraftReadme,
  updateWorkshopDraftOpeningPresets,
  updateWorkshopDraftStyle,
} from '@/modules/authoring/server/section-mutations';
import { draftStylePathSchemaV1 } from '@/modules/content/domain/draft';
import { entryIdSchema } from '@/modules/content/domain/primitives';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import { commitWorkshopProfileMutation } from '@/modules/identity/server/profile-persistence';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import {
  runWorkshopFailurePhase,
  runWorkshopFailurePhaseSync,
} from '@/platform/observability/server/failure-phase';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { z } from 'zod';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  projectWorkshopAuthoringHttpError,
  workshopAuthoringHttpError,
  workshopCreatedDraftEntryHttpResponseSchemaV1,
  workshopSavedAuthoringDraftHttpResponseSchemaV1,
} from './authoring-http';
import {
  assembleAuthoringCommand,
  readAuthoringCommand,
  readAuthoringParameters,
  WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_OPENING_PRESETS_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
  type AuthoringMutationBody,
  type DynamicParameters,
  type WorkshopEnvironment,
} from './authoring-mutation-http';
import {
  WORKSHOP_API_JSON_MAX_BYTES,
  WORKSHOP_API_NO_STORE_HEADERS,
} from './http';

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

export type WorkshopSectionMutationHandlerDependencies = Readonly<{
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
  environment: WorkshopEnvironment;
}>;

export function createWorkshopSectionMutationHttpHandlers(
  dependencies: WorkshopSectionMutationHandlerDependencies,
) {
  async function execute<Body extends AuthoringMutationBody, Locator, Command, Result>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Readonly<{
      method: 'DELETE' | 'POST' | 'PUT';
      bodySchema: z.ZodType<Body>;
      parametersSchema: z.ZodType<Locator>;
      commandSchema: z.ZodType<Command>;
      operation: string;
      maxBytes?: number;
      invoke: (
        actor: WorkshopActor,
        transaction: WorkshopDatabaseTransaction,
        command: Command,
      ) => Promise<Result>;
    }>,
    respond: (result: Result) => Response,
  ): Promise<Response> {
    try {
      const parsed = await runWorkshopFailurePhase('request_decode', () => readAuthoringCommand(
        request,
        options.method,
        options.bodySchema,
        dependencies.environment,
        options.operation,
        options.maxBytes ?? WORKSHOP_API_JSON_MAX_BYTES,
      ));
      if (!parsed.ok) return parsed.response;
      const parameters = await readAuthoringParameters(params, options.parametersSchema);
      if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
      const command = runWorkshopFailurePhaseSync('request_decode', () => assembleAuthoringCommand(
        options.commandSchema,
        parsed.command,
        parameters as object,
      ));
      const outcome = await dependencies.requestIdentity.withMutationActor(
        request,
        async (actor, transaction) => commitWorkshopProfileMutation(
          await runWorkshopFailurePhase('draft_persistence', () => options.invoke(
            actor, transaction, command,
          )),
        ),
        dependencies.environment,
      );
      return respond(outcome.result);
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

  async function saved<Body extends AuthoringMutationBody, Locator, Command>(
    request: Request,
    params: Promise<DynamicParameters>,
    options: Parameters<typeof execute<Body, Locator, Command, SavedAuthoringDraft>>[2],
  ): Promise<Response> {
    return execute(request, params, options, result => workshopBrowserJsonResponse(
      workshopSavedAuthoringDraftHttpResponseSchemaV1,
      { schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION, data: result },
      { headers: WORKSHOP_API_NO_STORE_HEADERS },
    ));
  }

  return Object.freeze({
    updateBasic: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftBasicBodySchemaV1,
        parametersSchema: draftParametersSchema,
        commandSchema: updateDraftBasicCommandSchemaV1,
        operation: 'updateBasic',
        invoke: updateWorkshopDraftBasic,
      },
    ),
    updateReadme: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftReadmeBodySchemaV1,
        parametersSchema: draftParametersSchema,
        commandSchema: updateDraftReadmeCommandSchemaV1,
        operation: 'updateReadme',
        maxBytes: WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
        invoke: updateWorkshopDraftReadme,
      },
    ),
    updateOpeningPresets: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftOpeningPresetsBodySchemaV2,
        parametersSchema: draftParametersSchema,
        commandSchema: updateDraftOpeningPresetsCommandSchemaV2,
        operation: 'updateOpeningPresets',
        maxBytes: WORKSHOP_OPENING_PRESETS_COMMAND_JSON_MAX_BYTES,
        invoke: updateWorkshopDraftOpeningPresets,
      },
    ),
    createStyle: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'POST',
        bodySchema: createDraftStyleBodySchemaV1,
        parametersSchema: draftParametersSchema,
        commandSchema: createDraftStyleCommandSchemaV1,
        operation: 'createStyle',
        maxBytes: WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES,
        invoke: createWorkshopDraftStyle,
      },
    ),
    updateStyle: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftStyleBodySchemaV1,
        parametersSchema: styleParametersSchema,
        commandSchema: updateDraftStyleCommandSchemaV1,
        operation: 'updateStyle',
        maxBytes: WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES,
        invoke: updateWorkshopDraftStyle,
      },
    ),
    deleteStyle: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'DELETE',
        bodySchema: deleteDraftStyleBodySchemaV1,
        parametersSchema: styleParametersSchema,
        commandSchema: deleteDraftStyleCommandSchemaV1,
        operation: 'deleteStyle',
        invoke: deleteWorkshopDraftStyle,
      },
    ),
    reorderStyles: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: reorderDraftStylesBodySchemaV1,
        parametersSchema: draftParametersSchema,
        commandSchema: reorderDraftStylesCommandSchemaV1,
        operation: 'reorderStyles',
        invoke: reorderWorkshopDraftStyles,
      },
    ),
    async createEntry(request: Request, params: Promise<DynamicParameters>) {
      return execute(
        request,
        params,
        {
          method: 'POST',
          bodySchema: createDraftEntryBodySchemaV1,
          parametersSchema: draftParametersSchema,
          commandSchema: createDraftEntryCommandSchemaV1,
          operation: 'create_entry',
          invoke: createWorkshopDraftEntry,
        },
        result => workshopBrowserJsonResponse(workshopCreatedDraftEntryHttpResponseSchemaV1, {
          schemaVersion: WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
          data: result,
        }, { status: 201, headers: WORKSHOP_API_NO_STORE_HEADERS }),
      );
    },
    importEntries: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'POST',
        bodySchema: importDraftEntriesBodySchemaV1,
        parametersSchema: draftParametersSchema,
        commandSchema: importDraftEntriesCommandSchemaV1,
        operation: 'importEntries',
        maxBytes: WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
        invoke: importWorkshopDraftEntries,
      },
    ),
    updateEntry: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftEntryBodySchemaV1,
        parametersSchema: entryParametersSchema,
        commandSchema: updateDraftEntryCommandSchemaV1,
        operation: 'updateEntry',
        maxBytes: WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES,
        invoke: updateWorkshopDraftEntry,
      },
    ),
    convertEntry: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'POST',
        bodySchema: convertDraftEntryBodySchemaV1,
        parametersSchema: entryParametersSchema,
        commandSchema: convertDraftEntryCommandSchemaV1,
        operation: 'convertEntry',
        invoke: convertWorkshopDraftEntry,
      },
    ),
    deleteEntry: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'DELETE',
        bodySchema: deleteDraftEntryBodySchemaV1,
        parametersSchema: entryParametersSchema,
        commandSchema: deleteDraftEntryCommandSchemaV1,
        operation: 'deleteEntry',
        invoke: deleteWorkshopDraftEntry,
      },
    ),
    deleteEntries: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'DELETE',
        bodySchema: deleteDraftEntriesBodySchemaV1,
        parametersSchema: draftParametersSchema,
        commandSchema: deleteDraftEntriesCommandSchemaV1,
        operation: 'deleteEntries',
        maxBytes: WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES,
        invoke: deleteWorkshopDraftEntries,
      },
    ),
    disableEntryRecursion: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'POST',
        bodySchema: disableEntryRecursionBodySchemaV1,
        parametersSchema: draftParametersSchema,
        commandSchema: disableEntryRecursionCommandSchemaV1,
        operation: 'disableEntryRecursion',
        invoke: disableWorkshopDraftEntryRecursion,
      },
    ),
    reorderEntries: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: reorderDraftEntriesBodySchemaV1,
        parametersSchema: draftParametersSchema,
        commandSchema: reorderDraftEntriesCommandSchemaV1,
        operation: 'reorderEntries',
        invoke: reorderWorkshopDraftEntries,
      },
    ),
  });
}

const requestIdentity = createWorkshopRegistryBackedRequestIdentity();

export const workshopAuthoringSectionMutationHandlers =
  createWorkshopSectionMutationHttpHandlers({
    requestIdentity,
    environment: process.env,
  });

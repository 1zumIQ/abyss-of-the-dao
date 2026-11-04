import 'server-only';

import { createWorkshopRegistryBackedRequestIdentity } from '@/app/workshop/_lib/request-identity-runtime';
import { evaluateWorkshopEditorScriptsAvailability } from '#workshop/provider/production-access';
import {
  convertDraftEntryBodySchemaV1,
  convertDraftEntryCommandSchemaV1,
  createDraftEntryBodySchema,
  createDraftEntryCommandSchema,
  deleteDraftEntriesBodySchemaV1,
  deleteDraftEntriesCommandSchemaV1,
  deleteDraftEntryBodySchemaV1,
  deleteDraftEntryCommandSchemaV1,
  disableEntryRecursionBodySchemaV1,
  disableEntryRecursionCommandSchemaV1,
  importDraftEntriesBodySchema,
  importDraftEntriesCommandSchema,
  reorderDraftEntriesBodySchema,
  reorderDraftEntriesCommandSchema,
  updateDraftEntryBodySchema,
  updateDraftEntryCommandSchema,
  updateDraftEntryMetadataBodySchemaV3,
  updateDraftEntryMetadataCommandSchemaV3,
} from '@daoyuan/editor/domain/entry-mutations';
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
} from '@daoyuan/editor/domain/section-mutations';
import { workshopDraftIdSchema } from '@daoyuan/editor/domain/contracts';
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
  updateWorkshopDraftEntryMetadata,
  updateWorkshopDraftReadme,
  updateWorkshopDraftOpeningPresets,
  updateWorkshopDraftStyle,
} from '@daoyuan/editor/authoring/server/section-mutations';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { requireWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { z } from 'zod';

import {
  WORKSHOP_AUTHORING_HTTP_SCHEMA_VERSION,
  workshopCreatedDraftEntryHttpResponseSchemaV1,
} from './http';
import {
  WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_README_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_OPENING_PRESETS_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_STYLE_COMMAND_JSON_MAX_BYTES,
  WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
  type DynamicParameters,
} from './mutation-http';
import {
  createWorkshopSectionMutationExecutor,
  workshopDraftParametersSchema,
  type WorkshopSectionMutationHandlerDependencies,
} from './section-mutation-executor';
import { WORKSHOP_API_NO_STORE_HEADERS } from '../../_lib/http';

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

export type { WorkshopSectionMutationHandlerDependencies };

export function createWorkshopSectionMutationHttpHandlers(
  dependencies: WorkshopSectionMutationHandlerDependencies,
) {
  const { execute, saved } = createWorkshopSectionMutationExecutor(dependencies);

  return Object.freeze({
    updateBasic: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftBasicBodySchemaV1,
        parametersSchema: workshopDraftParametersSchema,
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
        parametersSchema: workshopDraftParametersSchema,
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
        parametersSchema: workshopDraftParametersSchema,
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
        parametersSchema: workshopDraftParametersSchema,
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
        parametersSchema: workshopDraftParametersSchema,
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
          bodySchema: createDraftEntryBodySchema,
          parametersSchema: workshopDraftParametersSchema,
          commandSchema: createDraftEntryCommandSchema,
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
        bodySchema: importDraftEntriesBodySchema,
        parametersSchema: workshopDraftParametersSchema,
        commandSchema: importDraftEntriesCommandSchema,
        operation: 'importEntries',
        maxBytes: WORKSHOP_TAVERN_IMPORT_COMMAND_JSON_MAX_BYTES,
        // Regex/script uploads attach in the import's own Draft revision.
        invoke: (actor, transaction, command) => importWorkshopDraftEntries(actor, transaction, command, {
          entryContent: async () => ({
            environment: requireWorkshopDeploymentEnvironment(dependencies.environment),
            scriptAuthoringEnabled: await evaluateWorkshopEditorScriptsAvailability(),
          }),
        }),
      },
    ),
    updateEntry: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PUT',
        bodySchema: updateDraftEntryBodySchema,
        parametersSchema: entryParametersSchema,
        commandSchema: updateDraftEntryCommandSchema,
        operation: 'updateEntry',
        maxBytes: WORKSHOP_ENTRY_COMMAND_JSON_MAX_BYTES,
        invoke: updateWorkshopDraftEntry,
      },
    ),
    updateEntryMetadata: (request: Request, params: Promise<DynamicParameters>) => saved(
      request,
      params,
      {
        method: 'PATCH',
        bodySchema: updateDraftEntryMetadataBodySchemaV3,
        parametersSchema: entryParametersSchema,
        commandSchema: updateDraftEntryMetadataCommandSchemaV3,
        operation: 'updateEntryMetadata',
        invoke: async (actor, transaction, command) => updateWorkshopDraftEntryMetadata(actor, transaction, command, {
          scriptAuthoringEnabled: await evaluateWorkshopEditorScriptsAvailability(),
        }),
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
        parametersSchema: workshopDraftParametersSchema,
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
        parametersSchema: workshopDraftParametersSchema,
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
        bodySchema: reorderDraftEntriesBodySchema,
        parametersSchema: workshopDraftParametersSchema,
        commandSchema: reorderDraftEntriesCommandSchema,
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

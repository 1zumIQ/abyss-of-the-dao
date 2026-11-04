import 'server-only';

import { workshopDraftIdSchema } from '@daoyuan/editor/domain/contracts';
import {
  workshopAuthoringAssetsReadModelSchemaV1,
  workshopAuthoringEditorBasicSchemaV1,
  workshopAuthoringEditorRelationsSchemaV1,
  workshopAuthoringEntryListCodec,
  workshopAuthoringEntryReadModelCodec,
  workshopAuthoringEntrySourceCodec,
  type WorkshopAuthoringEntryList,
  type WorkshopAuthoringEntryReadModel,
  workshopAuthoringReadmeReadModelSchemaV1,
  workshopAuthoringOpeningPresetsReadModelSchemaV1,
  workshopAuthoringStyleListSchemaV1,
  workshopAuthoringStyleReadModelSchemaV1,
} from '@daoyuan/editor/authoring/domain/editor-read-model';
import {
  readAuthoringAssets,
  readAuthoringEditorBasic,
  readAuthoringEditorRelations,
  readAuthoringEntry,
  readAuthoringEntryList,
  readAuthoringEntryResourceReference,
  materializeAuthoringEntrySource,
  readAuthoringReadme,
  readAuthoringOpeningPresets,
  readAuthoringStyle,
  readAuthoringStyleList,
} from '@daoyuan/editor/authoring/server/section-read-query';
import { draftStylePathSchemaV1 } from '@daoyuan/domain/mod-content/draft';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { workshopReadOnlyRequestIdentity } from '@/app/workshop/_lib/read-only-request-identity';
import { createEntryContentResolver } from '@daoyuan/assets/server/entry-content-read-operations';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain/contracts';
import { z } from 'zod';
import { readWorkshopRouteParameters } from '../../_lib/http';

import {
  workshopAuthoringDataResponse,
  workshopAuthoringEnvelopeResponse,
  workshopAuthoringHttpError,
} from './http';
import {
  preflightAuthoringRead,
  reportAuthoringReadError,
  type DynamicParameters,
} from './read-http';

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

async function readSection<Parameters, Result>(
  request: Request,
  params: Promise<DynamicParameters>,
  options: Readonly<{
    parametersSchema: z.ZodType<Parameters>;
    respond: (result: Result) => Response;
    operation: string;
    read: (
      transaction: WorkshopDatabaseTransaction,
      actor: WorkshopActor,
      parameters: Parameters,
    ) => Promise<Result | null>;
  }>,
): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env);
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, options.parametersSchema);
  if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
  try {
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => options.read(transaction, actor, parameters),
      process.env,
    );
    return outcome?.result
      ? options.respond(outcome.result)
      : workshopAuthoringHttpError('NOT_FOUND', 404);
  } catch (error) {
    return reportAuthoringReadError(error, options.operation, request);
  }
}

/**
 * Readonly source of one Regex/script entry. The reference is read in the
 * read-only transaction; its resource is fetched and verified after it.
 */
async function readEntrySource(request: Request, params: Promise<DynamicParameters>): Promise<Response> {
  const rejected = preflightAuthoringRead(request, process.env);
  if (rejected) return rejected;
  const parameters = await readWorkshopRouteParameters(params, entryParametersSchema);
  if (!parameters) return workshopAuthoringHttpError('NOT_FOUND', 404);
  try {
    const outcome = await workshopReadOnlyRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => readAuthoringEntryResourceReference(transaction, actor, parameters),
      process.env,
    );
    const reference = outcome?.result;
    if (!reference) return workshopAuthoringHttpError('NOT_FOUND', 404);
    const source = await materializeAuthoringEntrySource(reference, createEntryContentResolver({
      privateStore: createWorkshopBlobReadPlatform().privateStore,
      packageRecordId: reference.packageRecordId,
    }));
    return workshopAuthoringEnvelopeResponse(workshopAuthoringEntrySourceCodec, source);
  } catch (error) {
    return reportAuthoringReadError(error, 'get_entry_source', request);
  }
}

export const workshopAuthoringSectionReadHandlers = Object.freeze({
  getEntrySource: readEntrySource,
  getBasic: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: draftParametersSchema,
      respond: (result) => workshopAuthoringDataResponse(workshopAuthoringEditorBasicSchemaV1, result),
      operation: 'get_editor_basic',
      read: (transaction, actor, { draftId }) => readAuthoringEditorBasic(
        transaction,
        actor,
        draftId,
      ),
    },
  ),
  getRelations: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: draftParametersSchema,
      respond: (result) => workshopAuthoringDataResponse(workshopAuthoringEditorRelationsSchemaV1, result),
      operation: 'get_editor_relations',
      read: (transaction, actor, { draftId }) => readAuthoringEditorRelations(
        transaction,
        actor,
        draftId,
      ),
    },
  ),
  getEntries: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: draftParametersSchema,
      respond: (result: WorkshopAuthoringEntryList) => workshopAuthoringEnvelopeResponse(
        workshopAuthoringEntryListCodec,
        result,
      ),
      operation: 'get_entry_list',
      read: (transaction, actor, { draftId }) => readAuthoringEntryList(
        transaction,
        actor,
        draftId,
      ),
    },
  ),
  getEntry: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: entryParametersSchema,
      respond: (result: WorkshopAuthoringEntryReadModel) => workshopAuthoringEnvelopeResponse(
        workshopAuthoringEntryReadModelCodec,
        result,
      ),
      operation: 'get_entry',
      read: (transaction, actor, address) => readAuthoringEntry(
        transaction,
        actor,
        address,
      ),
    },
  ),
  getReadme: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: draftParametersSchema,
      respond: (result) => workshopAuthoringDataResponse(workshopAuthoringReadmeReadModelSchemaV1, result),
      operation: 'get_readme',
      read: (transaction, actor, { draftId }) => readAuthoringReadme(
        transaction,
        actor,
        draftId,
      ),
    },
  ),
  getOpeningPresets: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: draftParametersSchema,
      respond: (result) => workshopAuthoringDataResponse(workshopAuthoringOpeningPresetsReadModelSchemaV1, result),
      operation: 'get_opening_presets',
      read: (transaction, actor, { draftId }) => readAuthoringOpeningPresets(
        transaction,
        actor,
        draftId,
      ),
    },
  ),
  getStyles: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: draftParametersSchema,
      respond: (result) => workshopAuthoringDataResponse(workshopAuthoringStyleListSchemaV1, result),
      operation: 'get_style_list',
      read: (transaction, actor, { draftId }) => readAuthoringStyleList(
        transaction,
        actor,
        draftId,
      ),
    },
  ),
  getStyle: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: styleParametersSchema,
      respond: (result) => workshopAuthoringDataResponse(workshopAuthoringStyleReadModelSchemaV1, result),
      operation: 'get_style',
      read: (transaction, actor, address) => readAuthoringStyle(
        transaction,
        actor,
        address,
      ),
    },
  ),
  getAssets: (request: Request, params: Promise<DynamicParameters>) => readSection(
    request,
    params,
    {
      parametersSchema: draftParametersSchema,
      respond: (result) => workshopAuthoringDataResponse(workshopAuthoringAssetsReadModelSchemaV1, result),
      operation: 'get_assets',
      read: (transaction, actor, { draftId }) => readAuthoringAssets(
        transaction,
        actor,
        draftId,
      ),
    },
  ),
});
